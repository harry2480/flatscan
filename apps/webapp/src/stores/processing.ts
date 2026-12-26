import { arrange } from '@/ai/layout';
import { getOcrEngine } from '@/ai/local-ocr';
import { createServerOcr, ServerError, type ServerFailure } from '@/ai/server';
import { OcrError } from '@/ai/types';
import { getImagingEngine } from '@/imaging/engine';
import { ImagingError } from '@/imaging/errors';
import type { RenderRequest, Table } from '@/imaging/types';
import { db } from '@/storage/db';
import { listProjects } from '@/storage/library';
import {
	editPages,
	getImage,
	type PageEdit,
	saveAnalysis,
	saveOcr,
	savePageFailure,
	saveRender,
} from '@/storage/pages';
import { getSettings } from '@/storage/settings';
import type { ImageRecord, OcrLanguage, OutputQuality, PageRecord } from '@/storage/types';
import { createQueue } from './queue';
import { reportSaveFailure, saving } from './save-failure';
import { getServerFor } from './server-access';

const QUALITY: Record<OutputQuality, { maxSide: number; quality: number }> = {
	light: { maxSide: 1600, quality: 0.75 },
	standard: { maxSide: 2400, quality: 0.85 },
	high: { maxSide: 3508, quality: 0.92 },
};
const LOW_MEMORY_MAX_SIDE = 1200;

export function renderRequest(
	page: PageRecord,
	size: { maxSide: number; quality: number },
	repaired: Blob | null = null,
): RenderRequest {
	if (!page.cropParameters) throw new Error('ページをまだ調べていません');
	// 曲面補正に失敗したページは、利用者がやり直すまで補正なしで作る。
	// 途中で急に成功すると、指を消した範囲などの位置が合わなくなる
	const curveFailed = page.issues.some((issue) => issue.kind === 'curve');
	return {
		corners: page.cropParameters.corners,
		split: page.splitParameters,
		correction: curveFailed
			? { ...page.correctionParameters, autoCurve: 0 }
			: page.correctionParameters,
		grid: page.curveGrid,
		mask: page.repairMask,
		repaired,
		detectFingers: false,
		...size,
	};
}

export const getRepairedImage = async (page: PageRecord): Promise<Blob | null> =>
	(page.repairedImageId && (await getImage(page.repairedImageId))) || null;

/** 中止したら、結果を待たずに戻る */
const orAborted = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
	new Promise((resolve, reject) => {
		signal.addEventListener('abort', () => reject(signal.reason), { once: true });
		work.then(resolve, reject);
	});

/** 失敗の種類をページに記録する。保存の失敗だけは画面全体で知らせる */
async function renderPage(pageId: string, signal: AbortSignal): Promise<void> {
	try {
		let page = await db.pages.get(pageId);
		if (!page) return;
		const original = await getImage(page.originalImageId);
		if (!original) throw new ImagingError('broken');
		const engine = getImagingEngine();

		if (!page.cropParameters) {
			const analysis = await engine.analyze(original, { spread: page.captureMode === 'spread' });
			signal.throwIfAborted();
			const [, otherSide] = await saveAnalysis(pageId, analysis);
			if (otherSide) useRenderQueue.getState().add([otherSide], { urgent: true });
			page = await db.pages.get(pageId);
			if (!page) return;
		}

		const size = QUALITY[(await getSettings()).outputQuality];
		const request = {
			...renderRequest(page, size, await getRepairedImage(page)),
			maxSide: page.maxSideOverride ?? size.maxSide,
			detectFingers: page.captureMode !== 'document' && page.repairState === 'none',
		};
		signal.throwIfAborted();
		const result = await orAborted(engine.render(original, request), signal);
		signal.throwIfAborted();
		await saveRender(pageId, page.revision, result);
	} catch (error) {
		if (signal.aborted) throw error;
		if (error instanceof ImagingError) await savePageFailure(pageId, error.reason);
		else reportSaveFailure(error, () => useRenderQueue.getState().add([pageId]));
		throw error;
	}
}

const IMAGING_REASONS = {
	memory: 'メモリ不足',
	broken: '画像が壊れています',
	unknown: '不明な原因',
};

export const useRenderQueue = createQueue(renderPage, (error) =>
	error instanceof ImagingError ? IMAGING_REASONS[error.reason] : '保存できませんでした',
);

export const SERVER_REASONS: Record<ServerFailure, string> = {
	offline: 'サーバーにつながりません',
	timeout: 'サーバーから時間内に返事がありません',
	server: 'サーバーで処理できませんでした',
	denied: 'サーバーのアクセスキーが違います',
	disabled: 'サーバーを使わない設定になっています',
};

export type OcrPlace = 'local' | 'server';

/** 読み取り方と場所。頼まれたときの指定を、待つ間もやり直すときも変えない */
const ocrOptions = new Map<string, { language: OcrLanguage; place: OcrPlace }>();

export const ocrPlaceOf = (pageId: string): OcrPlace => ocrOptions.get(pageId)?.place ?? 'local';

async function recognizePage(pageId: string, signal: AbortSignal): Promise<void> {
	const { language, place } = ocrOptions.get(pageId) ?? { language: 'mixed', place: 'local' };
	const page = await db.pages.get(pageId);
	if (!page) return;
	const image = page.processedImageId ? await getImage(page.processedImageId) : undefined;
	if (!image) throw new OcrError('failed');
	const engine = place === 'server' ? createServerOcr(await getServerFor('ocr')) : getOcrEngine();
	const output = await engine.recognize(image, language, signal);
	signal.throwIfAborted();
	// 表を探せなくても、読み取った文字は残す
	const tables = await getImagingEngine()
		.findTables(image)
		.catch((): Table[] => []);
	signal.throwIfAborted();
	const { width, height } = page;
	const arranged = arrange(output.lines, tables, {
		vertical: language === 'vertical',
		aspect: width / height,
	});
	try {
		await saveOcr(
			pageId,
			{
				...arranged,
				language,
				confidence: output.confidence,
				modelVersion: output.modelVersion,
			},
			page.processedImageId,
		);
	} catch (error) {
		reportSaveFailure(error, () => useOcrQueue.getState().add([pageId]));
		throw error;
	}
}

export const useOcrQueue = createQueue(recognizePage, (error) => {
	if (error instanceof ServerError) return SERVER_REASONS[error.reason];
	if (!(error instanceof OcrError)) return '保存できませんでした';
	return error.reason === 'assets'
		? '読み取りに必要なファイルを読み込めません'
		: '読み取れませんでした';
});

export function startOcr(pageIds: string[], language: OcrLanguage, place: OcrPlace): void {
	for (const id of pageIds) ocrOptions.set(id, { language, place });
	useOcrQueue.getState().add(pageIds);
}

/** 設定でサーバーを使わないことにしたとき、送っている途中の読み取りを止める */
export function stopServerOcr(): void {
	const { items, stop } = useOcrQueue.getState();
	if (items.some((i) => i.status === 'running' && ocrPlaceOf(i.pageId) === 'server')) stop();
}

/** 編集を保存し、画像を作り直す */
export async function applyEdit(
	pageIds: string[],
	edit: (page: PageRecord) => PageEdit,
	image?: ImageRecord,
): Promise<void> {
	await saving(async () => {
		await editPages(pageIds, edit, { rerender: true, image });
		useRenderQueue.getState().add(pageIds, { urgent: true });
	});
}

export const retryWithLowerQuality = (pageIds: string[]): Promise<void> =>
	applyEdit(pageIds, () => ({ maxSideOverride: LOW_MEMORY_MAX_SIDE }));

export interface Unfinished {
	bookId: string;
	pageCount: number;
}

/** 前回終わらなかった処理を続ける。その本の情報を返す */
export async function resumePending(): Promise<Unfinished | null> {
	const ids = new Set(await db.pages.where('processingStatus').equals('pending').primaryKeys());
	const books = (await listProjects()).filter((p) => p.pageIds.some((id) => ids.has(id)));
	if (books.length === 0) return null;
	useRenderQueue.getState().add(books.flatMap((p) => p.pageIds).filter((id) => ids.has(id)));
	return { bookId: books[0].id, pageCount: books[0].pageIds.length };
}
