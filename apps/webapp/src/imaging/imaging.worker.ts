import cvPromise from '@techstark/opencv-js';
import type { Mat } from '@techstark/opencv-js';
import { prepareModels } from '@/ai/page-models';
import { ImagingError, type ImagingFailure } from './errors';
import { analyzeImage, type CV, detectPageQuad, findTables, renderPage } from './pipeline';
import type { WorkerRequest, WorkerResponse } from './protocol';
import type { PageModels, RenderResult } from './types';

const ready = Promise.resolve(cvPromise) as Promise<CV>;

async function decode(cv: CV, blob: Blob): Promise<Mat> {
	const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() => {
		throw new ImagingError('broken');
	});
	const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (!context) throw new ImagingError('memory');
	context.drawImage(bitmap, 0, 0);
	bitmap.close();
	return cv.matFromImageData(context.getImageData(0, 0, canvas.width, canvas.height));
}

async function encode(image: Mat, quality: number, maxSide?: number): Promise<Blob> {
	const canvas = new OffscreenCanvas(image.cols, image.rows);
	const context = canvas.getContext('2d');
	if (!context) throw new ImagingError('memory');
	context.putImageData(
		new ImageData(new Uint8ClampedArray(image.data), image.cols, image.rows),
		0,
		0,
	);
	const scale = maxSide ? Math.min(1, maxSide / Math.max(image.cols, image.rows)) : 1;
	if (scale === 1) return canvas.convertToBlob({ type: 'image/jpeg', quality });
	const small = new OffscreenCanvas(
		Math.max(1, Math.round(image.cols * scale)),
		Math.max(1, Math.round(image.rows * scale)),
	);
	const smallContext = small.getContext('2d');
	if (!smallContext) throw new ImagingError('memory');
	smallContext.imageSmoothingQuality = 'high';
	smallContext.drawImage(canvas, 0, 0, small.width, small.height);
	return small.convertToBlob({ type: 'image/jpeg', quality });
}

async function handle(request: WorkerRequest, models: PageModels) {
	const cv = await ready;
	if (request.method === 'detectFrame') {
		const frame = cv.matFromImageData(request.frame);
		try {
			return detectPageQuad(cv, frame);
		} finally {
			frame.delete();
		}
	}
	if (request.method === 'findTables') {
		const image = await decode(cv, request.image);
		try {
			return findTables(cv, image);
		} finally {
			image.delete();
		}
	}
	const original = await decode(cv, request.original);
	let repaired: Mat | null = null;
	try {
		if (request.method === 'analyze') return analyzeImage(cv, original, request.spread);
		if (request.request.repaired) repaired = await decode(cv, request.request.repaired);
		const { page, ...found } = await renderPage(cv, original, request.request, models, repaired);
		try {
			const result: RenderResult = {
				image: await encode(page, request.request.quality),
				thumbnail: await encode(page, 0.8, 460),
				width: page.cols,
				height: page.rows,
				...found,
			};
			return result;
		} finally {
			page.delete();
		}
	} finally {
		original.delete();
		repaired?.delete();
	}
}

function classify(error: unknown): ImagingFailure {
	if (error instanceof ImagingError) return error.reason;
	// OpenCV.js の例外は数値で届くことがある
	const message = error instanceof Error ? error.message : String(error);
	return /memory|allocat|out of bounds/i.test(message) ? 'memory' : 'unknown';
}

function neededModels(request: WorkerRequest) {
	if (request.method !== 'render') return { curve: false, finger: false };
	const { correction, grid, detectFingers } = request.request;
	return { curve: correction.autoCurve > 0 && !grid, finger: detectFingers };
}

// 1 枚ずつ処理してメモリの使いすぎを防ぐ
let queue: Promise<unknown> = Promise.resolve();

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
	const request = event.data;
	// モデルの取得は列の外で待ち、その間も枠の検出などを止めない
	const models = await prepareModels(neededModels(request));
	queue = queue.then(async () => {
		let response: WorkerResponse;
		try {
			response = { id: request.id, ok: true, result: await handle(request, models) };
		} catch (error) {
			response = { id: request.id, ok: false, reason: classify(error) };
		}
		self.postMessage(response);
	});
};
