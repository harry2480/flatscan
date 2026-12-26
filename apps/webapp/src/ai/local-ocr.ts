import type { Bbox, Page as TesseractPage, PSM, Worker as TesseractWorker } from 'tesseract.js';
import workerUrl from 'tesseract.js/dist/worker.min.js?url';
import coreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url';
import { tidyLine } from './ocr-text';
import { type OcrEngine, OcrError, type OcrMode, type OcrOutput } from './types';

const MODEL_VERSION = 'tesseract.js 7.0.0 / 4.0.0_best_int';

/** vite.config.ts が言語データを置く場所 */
const LANGUAGE_PATH = '/ocr/4.0.0_best_int';

const LANGUAGES: Record<OcrMode, string> = {
	horizontal: 'jpn',
	vertical: 'jpn_vert',
	english: 'eng',
	mixed: 'jpn+eng',
};

interface Reader {
	worker: TesseractWorker;
	/** ページ全体を読むときのレイアウト */
	layout: PSM;
	/** 離れた文字を探すときのレイアウト */
	sparse: PSM;
}

type Line = OcrOutput['lines'][number];
type Size = { width: number; height: number };

const toBox = (box: Bbox, { width, height }: Size) => ({
	x: box.x0 / width,
	y: box.y0 / height,
	width: (box.x1 - box.x0) / width,
	height: (box.y1 - box.y0) / height,
});

const toLines = (data: TesseractPage, { width, height }: Size): Line[] =>
	(data.blocks ?? [])
		.flatMap((block) => block.paragraphs)
		.flatMap((paragraph) => paragraph.lines)
		.map((line) => ({
			text: tidyLine(line.text),
			...toBox(line.bbox, { width, height }),
			words: line.words.map((word) => ({
				text: word.text,
				...toBox(word.bbox, { width, height }),
			})),
		}))
		.filter((line) => line.text);

const overlaps = (a: Line, b: Line) =>
	a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** 余白に 1 つだけある数字は全体の読み取りから漏れやすいため、上下の端だけをもう一度探す */
async function findPageNumber(
	{ worker, layout, sparse }: Reader,
	image: Blob,
	size: Size,
): Promise<Line | undefined> {
	const band = Math.round(size.height * 0.14);
	await worker.setParameters({ tessedit_pageseg_mode: sparse });
	try {
		for (const top of [size.height - band, 0]) {
			const { data } = await worker.recognize(
				image,
				{ rectangle: { left: 0, top, width: size.width, height: band } },
				{ text: true, blocks: true },
			);
			const found = toLines(data, size).filter((line) => /^\d{1,4}$/.test(line.text));
			if (found.length === 1) return found[0];
		}
		return undefined;
	} finally {
		await worker.setParameters({ tessedit_pageseg_mode: layout });
	}
}

/** 端末の中だけで読み取る。必要なファイルはこのアプリと同じ場所から取得する */
function createLocalOcr(): OcrEngine {
	let current: { mode: OcrMode; reader: Promise<Reader> } | null = null;

	async function start(mode: OcrMode): Promise<Reader> {
		const { createWorker, PSM } = await import('tesseract.js');
		const absolute = (url: string) => new URL(url, location.href).href;
		// 言語データの取得に失敗すると createWorker は完了しないため、errorHandler で受け取る
		const worker = await new Promise<TesseractWorker>((resolve, reject) => {
			const fail = () => reject(new OcrError('assets'));
			createWorker(LANGUAGES[mode], 1, {
				workerPath: absolute(workerUrl),
				corePath: absolute(coreUrl),
				langPath: absolute(LANGUAGE_PATH),
				workerBlobURL: false,
				// 保存は Service Worker に任せる
				cacheMethod: 'none',
				errorHandler: fail,
			}).then(resolve, fail);
		});
		const layout = mode === 'vertical' ? PSM.SINGLE_BLOCK_VERT_TEXT : PSM.AUTO;
		await worker.setParameters({ tessedit_pageseg_mode: layout });
		return { worker, layout, sparse: PSM.SPARSE_TEXT };
	}

	async function stop(): Promise<void> {
		const stopping = current;
		current = null;
		await stopping?.reader.then(({ worker }) => worker.terminate()).catch(() => {});
	}

	return {
		async recognize(image, mode, signal): Promise<OcrOutput> {
			signal.throwIfAborted();
			if (current?.mode !== mode) {
				await stop();
				current = { mode, reader: start(mode) };
			}
			const running = current;
			// 中止したら Worker ごと止める。次の読み取りで作り直す
			const aborted = new Promise<never>((_, reject) => {
				signal.addEventListener(
					'abort',
					() => {
						void stop();
						reject(signal.reason);
					},
					{ once: true },
				);
			});
			try {
				const bitmap = await createImageBitmap(image);
				const { width, height } = bitmap;
				bitmap.close();
				const work = running.reader.then(async (reader) => {
					const { data } = await reader.worker.recognize(image, {}, { text: true, blocks: true });
					const folio = await findPageNumber(reader, image, { width, height });
					return { data, folio };
				});
				const { data, folio } = await Promise.race([work, aborted]);
				const lines = toLines(data, { width, height });
				if (folio && !lines.some((line) => overlaps(line, folio))) lines.push(folio);
				return {
					lines,
					confidence: Math.round(data.confidence),
					modelVersion: MODEL_VERSION,
				};
			} catch (error) {
				if (signal.aborted) throw signal.reason;
				void stop();
				throw error instanceof OcrError ? error : new OcrError('failed');
			}
		},
	};
}

let engine: OcrEngine | null = null;

export function getOcrEngine(): OcrEngine {
	engine ??= createLocalOcr();
	return engine;
}
