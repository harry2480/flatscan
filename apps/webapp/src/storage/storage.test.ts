// @vitest-environment node
import 'fake-indexeddb/auto';
import { Dexie } from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { analysis, pageRecord, render } from '../../test/fixtures';
import { BackupError, createBackup, openBackup, summarizeLibrary } from './backup';
import { db } from './db';
import {
	collectGarbage,
	createFolder,
	createProject,
	deleteFolder,
	deleteProjects,
	duplicateProjects,
	listProjects,
	moveProjects,
	purgeDeletedProjects,
	restoreProjects,
	updateProject,
} from './library';
import {
	addPages,
	duplicatePages,
	editOcrText,
	editPages,
	getImage,
	getOcr,
	getPages,
	saveAnalysis,
	saveOcr,
	savePageFailure,
	saveRender,
} from './pages';
import { migrateRecord } from './migrate';
import { searchText } from './search';
import type { PageRecord } from './types';

const image = (name: string) => ({ name, blob: new Blob([name], { type: 'image/jpeg' }) });

async function bookWith(...names: string[]) {
	const bookId = await createProject('本');
	const pageIds = await addPages(bookId, names.map(image), {
		mode: 'document',
		position: 'end',
		colorMode: 'color',
	});
	return { bookId, pageIds };
}

const orderOf = async (bookId: string) => (await db.projects.get(bookId))?.pageIds;

const ocr = (text: string) => ({
	language: 'horizontal' as const,
	text,
	lines: [],
	confidence: 90,
	modelVersion: 'test',
});

beforeEach(async () => {
	await Promise.all(db.tables.map((table) => table.clear()));
});

describe('ページの追加と処理', () => {
	it('選んだ順に登録し、元画像をそのまま残す', async () => {
		const { bookId, pageIds } = await bookWith('a.jpg', 'b.jpg');

		expect(await orderOf(bookId)).toEqual(pageIds);
		const [page] = await getPages(pageIds);
		expect(await (await getImage(page.originalImageId))?.text()).toBe('a.jpg');
	});

	it('指定したページの次に入れ、差し替えは同じ位置に入る', async () => {
		const { bookId, pageIds } = await bookWith('a.jpg', 'b.jpg');
		const options = { mode: 'document', colorMode: 'color' } as const;

		const [inserted] = await addPages(bookId, [image('c.jpg')], {
			...options,
			position: { after: pageIds[0] },
		});
		const [replaced] = await addPages(bookId, [image('d.jpg')], {
			...options,
			position: { replace: pageIds[0] },
		});

		expect(await orderOf(bookId)).toEqual([replaced, inserted, pageIds[1]]);
	});

	it('見開きは左右 2 ページに分け、元画像を共有する', async () => {
		const bookId = await createProject('本');
		const [pageId] = await addPages(bookId, [image('spread.jpg')], {
			mode: 'spread',
			position: 'end',
			colorMode: 'color',
		});

		const ids = await saveAnalysis(pageId, analysis({ splitRatio: 0.48 }));

		expect(await orderOf(bookId)).toEqual(ids);
		const [left, right] = await getPages(ids);
		expect(left.splitParameters).toEqual({ side: 'left', ratio: 0.48 });
		expect(right.splitParameters).toEqual({ side: 'right', ratio: 0.48 });
		expect(left.originalImageId).toBe(right.originalImageId);
	});

	it('補正画像を差し替えても元画像は残り、古い補正画像は消える', async () => {
		const { pageIds } = await bookWith('a.jpg');
		await saveRender(pageIds[0], 0, render());
		const [before] = await getPages(pageIds);

		await saveRender(pageIds[0], 0, render());

		const [after] = await getPages(pageIds);
		expect(await getImage(before.processedImageId ?? '')).toBeUndefined();
		expect(await getImage(after.originalImageId)).toBeDefined();
		expect(await db.images.count()).toBe(3);
	});

	it('複製したページが使っている補正画像は消さない', async () => {
		const { bookId, pageIds } = await bookWith('a.jpg');
		await saveRender(pageIds[0], 0, render());
		await duplicatePages(bookId, pageIds);
		const order = (await orderOf(bookId)) ?? [];

		await saveRender(pageIds[0], 0, render());

		const [, copy] = await getPages(order);
		expect(await getImage(copy.processedImageId ?? '')).toBeDefined();
	});

	it('処理中に編集されたページは、処理が終わっても未処理のまま残す', async () => {
		const { pageIds } = await bookWith('a.jpg');
		await editPages(pageIds, () => ({ repairState: 'review' }), { rerender: true });

		await saveRender(pageIds[0], 0, render());
		expect((await getPages(pageIds))[0].processingStatus).toBe('pending');

		await saveRender(pageIds[0], 1, render());
		expect((await getPages(pageIds))[0].processingStatus).toBe('done');
	});

	it('処理に失敗しても元画像と直前の補正画像が残る', async () => {
		const { pageIds } = await bookWith('a.jpg');
		await saveRender(pageIds[0], 0, render());

		await savePageFailure(pageIds[0], 'memory');

		const [page] = await getPages(pageIds);
		expect(page.processingStatus).toBe('failed');
		expect(await getImage(page.originalImageId)).toBeDefined();
		expect(await getImage(page.processedImageId ?? '')).toBeDefined();
	});

	it('画像を直すと、読み取った文字の再確認を求める', async () => {
		const { pageIds } = await bookWith('a.jpg');
		await saveRender(pageIds[0], 0, render());
		await saveOcr(pageIds[0], ocr('本文'));

		await saveRender(pageIds[0], 0, render());

		const result = (await db.ocrResults.toArray())[0];
		expect(result).toMatchObject({ text: '本文', stale: true });
		await editOcrText(result.id, '直した本文');
		expect((await db.ocrResults.toArray())[0].stale).toBe(false);
	});
});

describe('本棚', () => {
	it('削除した本は元に戻せ、片付けた後は画像ごと消える', async () => {
		const { bookId } = await bookWith('a.jpg');

		await deleteProjects([bookId]);
		expect(await listProjects()).toEqual([]);
		await restoreProjects([bookId]);
		expect(await listProjects()).toHaveLength(1);

		await deleteProjects([bookId]);
		await purgeDeletedProjects();
		expect(await db.images.count()).toBe(0);
		expect(await db.pages.count()).toBe(0);
	});

	it('本から外したページは、起動時の片付けまで残す', async () => {
		const { bookId, pageIds } = await bookWith('a.jpg', 'b.jpg');
		await updateProject(bookId, { pageIds: [pageIds[1]] });

		await purgeDeletedProjects();
		expect(await db.pages.count()).toBe(2);

		await collectGarbage();
		expect(await db.pages.count()).toBe(1);
		expect(await db.images.count()).toBe(1);
	});

	it('片方の本を消しても、複製した本の画像は残る', async () => {
		const { bookId } = await bookWith('a.jpg');
		const [copyId] = await duplicateProjects([bookId]);

		await deleteProjects([bookId]);
		await collectGarbage();

		const copy = await db.projects.get(copyId);
		const [page] = await getPages(copy?.pageIds ?? []);
		expect(copy?.name).toBe('本のコピー');
		expect(await getImage(page.originalImageId)).toBeDefined();
	});

	it('フォルダを消すと中の本は本棚へ戻り、取り消すとフォルダに戻る', async () => {
		const { bookId } = await bookWith();
		const folderId = await createFolder('仕事');
		await moveProjects([bookId], folderId);

		const undo = await deleteFolder(folderId);
		expect((await db.projects.get(bookId))?.folderId).toBeNull();

		await undo();
		expect((await db.projects.get(bookId))?.folderId).toBe(folderId);
		expect(await db.folders.count()).toBe(1);
	});
});

describe('本の中の検索', () => {
	it('改行をまたぐ言葉を見つけ、前後の文字を返す', async () => {
		const { pageIds } = await bookWith('a.jpg', 'b.jpg');
		await saveOcr(pageIds[1], ocr('冷えた窓の性\n能を調べる'));

		const hits = await searchText('性能');

		expect(hits).toHaveLength(1);
		expect(hits[0]).toMatchObject({
			pageNumber: 2,
			before: '冷えた窓の',
			match: '性能',
			after: 'を調べる',
		});
	});
});

describe('バックアップ', () => {
	async function library() {
		const { bookId, pageIds } = await bookWith('a.jpg', 'b.jpg');
		await moveProjects([bookId], await createFolder('仕事'));
		await saveRender(pageIds[0], 0, render());
		await editPages(pageIds, () => ({ resolvedIssues: ['cut'] }), { rerender: false });
		await saveOcr(pageIds[0], ocr('本文'));
		return bookId;
	}

	it('別の環境に、元画像・編集内容・文字を復元できる', async () => {
		await library();
		const file = await createBackup();
		await Promise.all(db.tables.map((table) => table.clear()));

		const backup = await openBackup(file);
		expect(backup).toMatchObject({ projectCount: 1, pageCount: 2, folderCount: 1 });
		expect(await db.projects.count()).toBe(0);
		await backup.restore();

		const [book] = await listProjects();
		const [page] = await getPages(book.pageIds);
		expect(await (await getImage(page.originalImageId))?.text()).toBe('a.jpg');
		expect(page.resolvedIssues).toEqual(['cut']);
		expect((await db.ocrResults.get(page.ocrResultId ?? ''))?.text).toBe('本文');
		expect((await db.folders.get(book.folderId ?? ''))?.name).toBe('仕事');
	});

	it('今ある本を残したまま追加し、同じ名前のフォルダはまとめる', async () => {
		await library();

		await (await openBackup(await createBackup())).restore();

		expect(await summarizeLibrary()).toMatchObject({
			projectCount: 2,
			pageCount: 4,
			folderCount: 1,
		});
	});

	it('壊れたファイルは理由を付けて断り、データを変えない', async () => {
		await library();
		const file = await createBackup();

		await expect(openBackup(new Blob(['これは違うファイル']))).rejects.toEqual(
			new BackupError('format'),
		);
		await expect(openBackup(file.slice(0, file.size - 3))).rejects.toMatchObject({
			reason: 'truncated',
		});
		expect(await db.projects.count()).toBe(1);
	});
});

describe('保存形式の移行', () => {
	const old = () => {
		const correctionParameters: Partial<PageRecord['correctionParameters']> = {
			...pageRecord().correctionParameters,
			brightness: 70,
		};
		delete correctionParameters.autoCurve;
		delete correctionParameters.autoTone;
		return { ...pageRecord(), correctionParameters, schemaVersion: 1 } as PageRecord;
	};

	it('前の形式のページは、仕上がりが変わらない値で補う', () => {
		const page = old();

		migrateRecord(page);

		expect(page).toMatchObject({ schemaVersion: 2, curveGrid: null, repairedImageId: null });
		expect(page.correctionParameters).toMatchObject({
			brightness: 70,
			autoCurve: 0,
			autoTone: false,
		});
	});

	it('前の版で保存したデータベースを、画像を変えずに開ける', async () => {
		db.close();
		await db.delete();
		const before = new Dexie('flatscan');
		before.version(1).stores({
			folders: 'id, name',
			projects: 'id, folderId, updatedAt',
			pages: 'id, projectId, processingStatus',
			images: 'id',
			ocrResults: 'id, pageId',
			settings: 'id',
		});
		await before.table('pages').add(old());
		await before.table('images').add({ id: 'original', blob: new Blob(['photo']) });
		before.close();

		await db.open();

		expect(await db.pages.get('page')).toMatchObject({
			schemaVersion: 2,
			originalImageId: 'original',
			curveGrid: null,
		});
		expect(await (await getImage('original'))?.text()).toBe('photo');
	});

	it('今の形式のページは変えない', () => {
		const page = pageRecord({ curveGrid: [1] });

		migrateRecord(page);

		expect(page).toEqual(pageRecord({ curveGrid: [1] }));
	});
});

describe('AI で作った値の保存', () => {
	const grid = [0.1, 0.2];

	it('曲面補正の格子を残し、処理中に編集されていたら捨てる', async () => {
		const { pageIds } = await bookWith('a', 'b');
		await editPages([pageIds[1]], () => ({}), { rerender: true });

		await saveRender(pageIds[0], 0, render({ grid }));
		await saveRender(pageIds[1], 0, render({ grid }));

		const [first, second] = await getPages(pageIds);
		expect(first).toMatchObject({ curveGrid: grid, processingStatus: 'done' });
		expect(second).toMatchObject({ curveGrid: null, processingStatus: 'pending' });
	});

	it('曲面補正の失敗を知らせ、次に成功したら消す', async () => {
		const { pageIds } = await bookWith('a');

		await saveRender(pageIds[0], 0, render({ curveFailure: 'model' }));
		expect((await getPages(pageIds))[0].issues).toEqual([{ kind: 'curve', reason: 'model' }]);

		// 補正なしで作り直しても、直っていないことは知らせ続ける
		await saveRender(pageIds[0], 0, render());
		expect((await getPages(pageIds))[0].issues).toEqual([{ kind: 'curve', reason: 'model' }]);

		await saveRender(pageIds[0], 0, render({ grid }));
		expect((await getPages(pageIds))[0].issues).toEqual([]);
	});

	it('読み取る間に画像が変わったら、文字の再確認を求める', async () => {
		const { pageIds } = await bookWith('a');
		await saveRender(pageIds[0], 0, render());
		const [{ processedImageId }] = await getPages(pageIds);
		await saveRender(pageIds[0], 0, render());

		await saveOcr(pageIds[0], ocr('本文'), processedImageId);

		expect(await getOcr((await getPages(pageIds))[0])).toMatchObject({ stale: true });
	});

	it('修復した画像を、整理で消さず、バックアップにも含める', async () => {
		const { pageIds } = await bookWith('a');
		const image = { id: 'repaired', blob: new Blob(['repaired']) };
		await editPages(pageIds, () => ({ repairedImageId: image.id }), { rerender: false, image });

		await collectGarbage();
		await (await openBackup(await createBackup())).restore();

		const pages = await db.pages.toArray();
		expect(pages).toHaveLength(2);
		for (const page of pages) {
			expect(await (await getImage(page.repairedImageId ?? ''))?.text()).toBe('repaired');
		}
	});
});
