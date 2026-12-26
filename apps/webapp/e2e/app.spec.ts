import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { createPhoto } from './photos';

const TEXT = ['Hello FlatScan 2026', 'The quick brown fox', 'jumps over the lazy dog'];

async function importPhotos(
	page: Page,
	files: { name: string; mimeType: string; buffer: Buffer }[],
	mode = '書籍',
) {
	await page.goto('/#/import');
	await page.getByLabel(/写真を選ぶ/).setInputFiles(files);
	await page.getByRole('button', { name: mode, exact: true }).click();
	await page.getByRole('button', { name: /件を追加する/ }).click();
	await page.waitForURL(/#\/book\//);
}

const bookHash = (page: Page) => new URL(page.url()).hash.split('/').slice(0, 3).join('/');

/** 補正が終わるまで待つ */
async function waitForProcessing(page: Page) {
	await page.goto(`/#/progress`);
	await expect(page.getByText('処理が終わりました')).toBeVisible({ timeout: 60_000 });
}

test('本棚を表示し、外部へ通信しない', async ({ page, baseURL }) => {
	const external: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (!/^(blob|data):/.test(url) && !url.startsWith(baseURL ?? '')) external.push(url);
	});

	await page.goto('/');

	await expect(page.getByRole('heading', { level: 1, name: '本棚' })).toBeVisible();
	expect(external).toEqual([]);
});

test('写真を取り込み、補正して PDF を保存できる', async ({ page, baseURL }) => {
	const external: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (!/^(blob|data):/.test(url) && !url.startsWith(baseURL ?? '')) external.push(url);
	});
	await page.goto('/');
	const photo = await createPhoto(page, { lines: TEXT });

	await page.goto('/#/import');
	await page.getByLabel(/写真を選ぶ/).setInputFiles([
		{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo },
		{ name: 'memo.heic', mimeType: 'image/heic', buffer: Buffer.from('heic') },
		{ name: 'broken.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('broken') },
	]);
	await expect(page.getByText('対応していない形式')).toBeVisible();
	await expect(page.getByText('画像が壊れています')).toBeVisible();
	await page.getByRole('button', { name: '1件を追加する' }).click();
	await page.waitForURL(/#\/book\//);
	const book = bookHash(page);
	await waitForProcessing(page);

	await page.goto(`/${book}/export`);
	await expect(page.getByText('1ページをPDFにします')).toBeVisible();
	const download = page.waitForEvent('download');
	await page.getByRole('button', { name: '保存する' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toMatch(/\.pdf$/);
	expect((await readFile(await file.path())).subarray(0, 5).toString()).toBe('%PDF-');
	await expect(page.getByText(/保存しました/)).toBeVisible();
	expect(external).toEqual([]);
});

test('見開きの写真を左右 2 ページに分ける', async ({ page }) => {
	await page.goto('/');
	const photo = await createPhoto(page, { lines: TEXT, spread: true });
	await importPhotos(
		page,
		[{ name: 'spread.jpg', mimeType: 'image/jpeg', buffer: photo }],
		'見開き',
	);
	const book = bookHash(page);
	await waitForProcessing(page);

	await page.goto(`/${book}/export`);
	await expect(page.getByText('2ページをPDFにします')).toBeVisible();
});

test('文字を読み取り、本の中を検索できる', async ({ page }) => {
	test.setTimeout(120_000);
	await page.goto('/');
	const photo = await createPhoto(page, { lines: TEXT });
	await importPhotos(page, [{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo }]);
	await waitForProcessing(page);
	await page.goBack();
	await page.getByRole('link', { name: '1ページ', exact: true }).click();
	await page.getByRole('link', { name: '文字', exact: true }).last().click();
	await page.getByRole('button', { name: '英語' }).click();
	await page.getByRole('button', { name: '読み取る', exact: true }).click();
	await expect(page.getByLabel('読み取った文字')).toHaveValue(/quick brown fox/, {
		timeout: 90_000,
	});

	await page.goto('/#/search');
	await page.getByLabel('本の文字を検索').fill('brown');
	await expect(page.getByText('1件')).toBeVisible();
});

test('一度開いた後はオフラインでも起動し、保存した本を開ける', async ({ page, context }) => {
	await page.goto('/');
	const photo = await createPhoto(page, { lines: TEXT });
	await importPhotos(page, [{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo }]);
	await waitForProcessing(page);
	await page.evaluate(() => navigator.serviceWorker.ready);

	await context.setOffline(true);
	await page.goto('/#/');
	await page.reload();

	await expect(page.getByRole('heading', { level: 1, name: '本棚' })).toBeVisible();
	await expect(page.getByText('1ページ')).toBeVisible();
});

test('端末内の AI で書籍のゆがみを直し、外部へ通信しない', async ({ page, baseURL }) => {
	const external: string[] = [];
	page.on('request', (request) => {
		const url = request.url();
		if (!/^(blob|data):/.test(url) && !url.startsWith(baseURL ?? '')) external.push(url);
	});
	await page.goto('/');
	const photo = await createPhoto(page, { lines: TEXT });
	await importPhotos(page, [{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo }]);
	const book = bookHash(page);
	await waitForProcessing(page);

	await page.goto(`/${book}`);
	await page.getByRole('link', { name: '1ページ', exact: true }).click();
	await page.getByRole('button', { name: 'ゆがみ' }).click();
	await expect(page.getByLabel('自動の強さ')).toHaveValue('100');
	const grid = await page.evaluate(
		() =>
			new Promise<number[] | null>((resolve, reject) => {
				const open = indexedDB.open('flatscan');
				open.onerror = () => reject(open.error);
				open.onsuccess = () => {
					const all = open.result.transaction('pages').objectStore('pages').getAll();
					all.onerror = () => reject(all.error);
					all.onsuccess = () => resolve(all.result[0].curveGrid);
				};
			}),
	);
	expect(grid).toHaveLength(2 * 31 * 45);
	expect(external).toEqual([]);
});

test('使うカメラを選べる', async ({ page, context }) => {
	await context.grantPermissions(['camera']);
	await page.goto('/#/capture');
	const camera = page.getByLabel('カメラ', { exact: true });
	await expect(camera.locator('option')).toHaveCount(3);
	const id = await camera.locator('option').nth(2).getAttribute('value');
	await camera.selectOption(id);
	await expect(page.getByRole('button', { name: '撮影する' })).toBeEnabled();
});

test('同意して読み取るボタンを押したときだけ、画像をサーバーへ送る', async ({ page }) => {
	const sent: string[] = [];
	const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
	let healthy = false;
	await page.route('https://ai.example/**', async (route) => {
		const request = route.request();
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
		const path = new URL(request.url()).pathname;
		sent.push(path);
		if (path === '/v1/status') return route.fulfill({ headers, json: { status: 'ok' } });
		if (!healthy) return route.fulfill({ status: 500, headers });
		const line = { text: 'サーバーの結果', x: 0.1, y: 0.1, width: 0.5, height: 0.05 };
		await route.fulfill({
			headers,
			json: { lines: [{ ...line, words: [line] }], confidence: 97, modelVersion: 'test' },
		});
	});
	await page.goto('/#/settings');
	await page.getByRole('button', { name: 'サーバー', exact: true }).click();
	await page.getByLabel('サーバーのアドレス').fill('https://ai.example');
	await page.getByLabel('アクセスキー').fill('secret');
	await page.getByRole('button', { name: '送ることに同意' }).click();
	await expect(page.getByText(/ai\.example/)).toBeVisible();

	const photo = await createPhoto(page, { lines: TEXT });
	await importPhotos(page, [{ name: 'a.jpg', mimeType: 'image/jpeg', buffer: photo }], '書類');
	const book = bookHash(page);
	await waitForProcessing(page);
	expect(sent).toEqual(['/v1/status']);

	await page.goto(`/${book}`);
	await page.getByRole('link', { name: '1ページ', exact: true }).click();
	await page.getByRole('link', { name: '文字', exact: true }).last().click();
	await page.getByRole('button', { name: 'サーバー', exact: true }).click();
	await page.getByRole('button', { name: '読み取る', exact: true }).click();
	await expect(page.getByText(/サーバーで処理できませんでした/)).toBeVisible();
	await expect(page.getByRole('button', { name: '端末の中で読み取る' })).toBeVisible();

	healthy = true;
	await page.getByRole('button', { name: 'もう一度読み取る' }).click();
	await expect(page.getByLabel('読み取った文字')).toHaveValue('サーバーの結果');
	expect(sent).toEqual(['/v1/status', '/v1/ocr', '/v1/ocr']);
});
