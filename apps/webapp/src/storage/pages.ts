import {
	type AnalyzeResult,
	type ColorMode,
	DEFAULT_CORRECTION,
	type RenderResult,
} from '@/imaging/types';
import { db, newId } from './db';
import { type CaptureMode, type OcrResult, type PageRecord, SCHEMA_VERSION } from './types';

export interface NewImage {
	blob: Blob;
	name: string;
}

/** ページを入れる場所。after は指定したページの次、replace は差し替え */
export type InsertPosition = { after: string } | { replace: string } | 'end';

function insertIds(pageIds: string[], added: string[], position: InsertPosition): string[] {
	const next = [...pageIds];
	if (position === 'end') return [...next, ...added];
	const target = 'after' in position ? position.after : position.replace;
	const index = next.indexOf(target);
	if (index < 0) return [...next, ...added];
	if ('after' in position) next.splice(index + 1, 0, ...added);
	else next.splice(index, 1, ...added);
	return next;
}

/** 元画像をそのまま保存し、未処理のページとして加える。補正は後から行う */
export async function addPages(
	projectId: string,
	images: NewImage[],
	options: { mode: CaptureMode; position: InsertPosition; colorMode: ColorMode },
): Promise<string[]> {
	return db.transaction('rw', db.projects, db.pages, db.images, async () => {
		const project = await db.projects.get(projectId);
		if (!project) throw new Error('本が見つかりません');
		const added: string[] = [];
		for (const image of images) {
			const originalImageId = newId();
			await db.images.add({ id: originalImageId, blob: image.blob });
			const page: PageRecord = {
				id: newId(),
				projectId,
				sourceName: image.name,
				captureMode: options.mode,
				originalImageId,
				processedImageId: null,
				thumbnailId: null,
				width: 0,
				height: 0,
				cropParameters: null,
				splitParameters: null,
				correctionParameters: { ...DEFAULT_CORRECTION, colorMode: options.colorMode },
				repairMask: [],
				repairState: 'none',
				issues: [],
				resolvedIssues: [],
				ocrResultId: null,
				processingStatus: 'pending',
				revision: 0,
				maxSideOverride: null,
				createdAt: Date.now(),
				schemaVersion: SCHEMA_VERSION,
			};
			await db.pages.add(page);
			added.push(page.id);
		}
		await db.projects.update(projectId, {
			pageIds: insertIds(project.pageIds, added, options.position),
			updatedAt: Date.now(),
		});
		return added;
	});
}

export async function getPages(pageIds: string[]): Promise<PageRecord[]> {
	return (await db.pages.bulkGet(pageIds)).filter((p) => p !== undefined);
}

export async function getImage(id: string): Promise<Blob | undefined> {
	return (await db.images.get(id))?.blob;
}

/**
 * 解析結果を保存する。見開きは左右 2 ページに分け、元画像は共有する。
 * 処理を続けるページの ID を返す。
 */
export async function saveAnalysis(pageId: string, result: AnalyzeResult): Promise<string[]> {
	return db.transaction('rw', db.projects, db.pages, async () => {
		const page = await db.pages.get(pageId);
		if (!page) return [];
		// 別のタブが先に調べ終えていたら、見開きを二重に分けない
		if (page.cropParameters) return [pageId];
		const base: PageRecord = {
			...page,
			cropParameters: {
				corners: result.corners,
				detected: { corners: result.corners, splitRatio: result.splitRatio },
			},
			issues: result.issues,
		};
		if (page.captureMode !== 'spread') {
			await db.pages.put(base);
			return [pageId];
		}
		const right = { ...base, id: newId() };
		await db.pages.bulkPut([
			{ ...base, splitParameters: { side: 'left', ratio: result.splitRatio } },
			{ ...right, splitParameters: { side: 'right', ratio: result.splitRatio } },
		]);
		await db.projects
			.where('id')
			.equals(page.projectId)
			.modify((project) => {
				project.pageIds = insertIds(project.pageIds, [right.id], { after: pageId });
			});
		return [pageId, right.id];
	});
}

/** 補正画像を差し替える。元画像には触れない。処理中に編集されていたら未処理のまま残す */
export async function saveRender(
	pageId: string,
	revision: number,
	result: RenderResult,
): Promise<void> {
	await db.transaction('rw', db.pages, db.images, db.ocrResults, async () => {
		const page = await db.pages.get(pageId);
		if (!page) return;
		const processedImageId = newId();
		const thumbnailId = newId();
		await db.images.bulkAdd([
			{ id: processedImageId, blob: result.image },
			{ id: thumbnailId, blob: result.thumbnail },
		]);
		const issues = page.issues.filter((issue) => issue.kind !== 'failed');
		if (result.finger && page.repairState === 'none') {
			const others = issues.filter((issue) => issue.kind !== 'finger');
			issues.splice(0, issues.length, ...others, { kind: 'finger', ...result.finger });
		}
		await db.pages.update(pageId, {
			processedImageId,
			thumbnailId,
			width: result.width,
			height: result.height,
			issues,
			processingStatus: page.revision === revision ? 'done' : 'pending',
		});
		// 複製したページが同じ画像を使っていることがある
		const inUse = await db.pages
			.filter(
				(p) => p.processedImageId === page.processedImageId || p.thumbnailId === page.thumbnailId,
			)
			.count();
		if (inUse === 0) {
			await db.images.bulkDelete(
				[page.processedImageId, page.thumbnailId].filter((id) => id !== null),
			);
		}
		if (page.ocrResultId && page.processedImageId) {
			await db.ocrResults.update(page.ocrResultId, { stale: true });
		}
	});
}

export async function savePageFailure(
	pageId: string,
	reason: 'memory' | 'broken' | 'unknown',
): Promise<void> {
	await db.pages
		.where('id')
		.equals(pageId)
		.modify((page) => {
			page.processingStatus = 'failed';
			page.issues = [
				...page.issues.filter((issue) => issue.kind !== 'failed'),
				{ kind: 'failed', reason },
			];
		});
}

export type PageEdit = Partial<
	Pick<
		PageRecord,
		| 'cropParameters'
		| 'splitParameters'
		| 'correctionParameters'
		| 'repairMask'
		| 'repairState'
		| 'resolvedIssues'
		| 'issues'
		| 'maxSideOverride'
		| 'captureMode'
	>
>;

/** 編集内容を保存する。画像を作り直す変更なら rerender を付ける */
export async function editPages(
	pageIds: string[],
	edit: (page: PageRecord) => PageEdit,
	{ rerender }: { rerender: boolean },
): Promise<void> {
	await db.transaction('rw', db.pages, db.projects, async () => {
		const projectIds = new Set<string>();
		await db.pages
			.where('id')
			.anyOf(pageIds)
			.modify((page) => {
				projectIds.add(page.projectId);
				Object.assign(page, edit(page));
				if (!rerender) return;
				page.processingStatus = 'pending';
				page.revision += 1;
			});
		await db.projects
			.where('id')
			.anyOf([...projectIds])
			.modify({ updatedAt: Date.now() });
	});
}

export async function duplicatePages(projectId: string, pageIds: string[]): Promise<void> {
	await db.transaction('rw', db.projects, db.pages, db.ocrResults, async () => {
		const project = await db.projects.get(projectId);
		if (!project) return;
		let order = project.pageIds;
		for (const page of await getPages(pageIds)) {
			const id = newId();
			const ocr = page.ocrResultId ? await db.ocrResults.get(page.ocrResultId) : undefined;
			const ocrResultId = ocr ? newId() : null;
			if (ocr && ocrResultId) await db.ocrResults.add({ ...ocr, id: ocrResultId, pageId: id });
			await db.pages.add({ ...page, id, ocrResultId });
			order = insertIds(order, [id], { after: page.id });
		}
		await db.projects.update(projectId, { pageIds: order, updatedAt: Date.now() });
	});
}

/** 切り抜きで見開きにしたとき、反対側のページを次に加える */
export async function addOtherSide(pageId: string): Promise<string | null> {
	return db.transaction('rw', db.projects, db.pages, async () => {
		const page = await db.pages.get(pageId);
		if (!page?.splitParameters) return null;
		const id = newId();
		const side = page.splitParameters.side === 'left' ? 'right' : 'left';
		await db.pages.add({
			...page,
			id,
			splitParameters: { ...page.splitParameters, side },
			processedImageId: null,
			thumbnailId: null,
			repairMask: [],
			repairState: 'none',
			ocrResultId: null,
			processingStatus: 'pending',
		});
		await db.projects
			.where('id')
			.equals(page.projectId)
			.modify((project) => {
				project.pageIds = insertIds(project.pageIds, [id], { after: pageId });
			});
		return id;
	});
}

export async function getOcr(page: PageRecord): Promise<OcrResult | undefined> {
	return page.ocrResultId ? db.ocrResults.get(page.ocrResultId) : undefined;
}

export async function saveOcr(
	pageId: string,
	result: Pick<OcrResult, 'language' | 'text' | 'lines' | 'confidence' | 'modelVersion'>,
): Promise<void> {
	await db.transaction('rw', db.pages, db.ocrResults, async () => {
		const page = await db.pages.get(pageId);
		if (!page) return;
		const id = page.ocrResultId ?? newId();
		await db.ocrResults.put({
			...result,
			id,
			pageId,
			stale: false,
			updatedAt: Date.now(),
			schemaVersion: SCHEMA_VERSION,
		});
		await db.pages.update(pageId, { ocrResultId: id });
	});
}

/** 利用者の修正。位置情報は残す */
export async function editOcrText(resultId: string, text: string): Promise<void> {
	await db.ocrResults.update(resultId, { text, stale: false, updatedAt: Date.now() });
}
