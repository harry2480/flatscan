import { findCurveOnServer, repairOnServer, ServerError } from '@/ai/server';
import { getImagingEngine } from '@/imaging/engine';
import { ImagingError } from '@/imaging/errors';
import { isUsableGrid } from '@/imaging/geometry';
import { DEFAULT_CORRECTION, type MaskDot } from '@/imaging/types';
import { getImage } from '@/storage/pages';
import type { PageRecord } from '@/storage/types';
import { curveEdit } from './curve';
import { applyEdit, renderRequest } from './processing';
import { getServerFor } from './server-access';

/** 送る画像の大きさ。処理に必要な分だけにする */
const SENT = { maxSide: 1600, quality: 0.9 };

/** 送るための画像。切り抜いた外側と、色の補正の結果は含めない */
async function renderForServer(page: PageRecord, { flat }: { flat: boolean }) {
	const original = await getImage(page.originalImageId);
	if (!original) throw new ImagingError('broken');
	const request = renderRequest(page, SENT);
	const { curve, autoCurve } = request.correction;
	return getImagingEngine().render(original, {
		...request,
		correction: {
			...DEFAULT_CORRECTION,
			curve: flat ? curve : 50,
			autoCurve: flat ? autoCurve : 0,
			autoTone: false,
			removeShadow: false,
			sharpness: 0,
		},
		mask: [],
	});
}

/** 利用者がボタンを押したときだけ、曲面補正をサーバーで行う */
export async function flattenOnServer(page: PageRecord, signal: AbortSignal): Promise<void> {
	const { image } = await renderForServer(page, { flat: false });
	signal.throwIfAborted();
	const grid = await findCurveOnServer(await getServerFor('curve'), image, signal);
	if (!isUsableGrid(grid)) throw new ServerError('server');
	signal.throwIfAborted();
	await applyEdit([page.id], (p) => ({
		...curveEdit(p, { autoCurve: p.correctionParameters.autoCurve || 100 }),
		curveGrid: grid,
	}));
}

async function drawMask(dots: MaskDot[], width: number, height: number): Promise<Blob> {
	const canvas = new OffscreenCanvas(width, height);
	const context = canvas.getContext('2d');
	if (!context) throw new ImagingError('memory');
	context.fillRect(0, 0, width, height);
	context.fillStyle = '#fff';
	for (const dot of dots) {
		context.beginPath();
		context.arc(dot.x * width, dot.y * height, dot.r * width, 0, 2 * Math.PI);
		context.fill();
	}
	return canvas.convertToBlob({ type: 'image/png' });
}

/** 塗った範囲をサーバーの AI で描き直した画像。使うかどうかは利用者が見比べて決める */
export async function repairWithServer(
	page: PageRecord,
	dots: MaskDot[],
	signal: AbortSignal,
): Promise<Blob> {
	const { image, width, height } = await renderForServer(page, { flat: true });
	const mask = await drawMask(dots, width, height);
	signal.throwIfAborted();
	return repairOnServer(await getServerFor('repair'), image, mask, signal);
}
