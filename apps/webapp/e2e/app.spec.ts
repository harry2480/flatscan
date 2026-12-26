import { expect, test } from '@playwright/test';

test('ホーム画面を表示し、外部へ通信しない', async ({ page, baseURL }) => {
	const external: string[] = [];
	page.on('request', (request) => {
		if (!request.url().startsWith(baseURL ?? '')) external.push(request.url());
	});

	await page.goto('/');

	await expect(page.getByRole('heading', { level: 1, name: 'FlatScan Web' })).toBeVisible();
	expect(external).toEqual([]);
});

test('一度開いた後はオフラインでも起動できる', async ({ page, context }) => {
	await page.goto('/');
	await page.evaluate(() => navigator.serviceWorker.ready);

	await context.setOffline(true);
	await page.reload();

	await expect(page.getByRole('heading', { level: 1, name: 'FlatScan Web' })).toBeVisible();
});
