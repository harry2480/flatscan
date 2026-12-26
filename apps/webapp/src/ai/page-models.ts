import type { CurveGrid, PageModels, PixelImage } from '@/imaging/types';
import fingerUrl from './models/finger.onnx?url';
import { loadModel, patient } from './onnx';

/** scripts/fetch-models.mjs が置く場所 */
const CURVE_MODEL_URL = '/models/uvdoc.onnx';
/** UVDoc の、補正前の位置を表す格子（-1〜1） */
const CURVE_GRID_OUTPUT = 'Add.83';

/** モデルを待つ長さ。過ぎたら、モデルを使わない補正だけで先に仕上げる */
const WAIT_MS = 45_000;

const CURVE_SIZE = { width: 488, height: 712 };
/** ページの周りに足す黒い余白の割合。余白がないと、UVDoc はページの端を切り落とす */
const CURVE_MARGIN = 0.06;
/** tools/finger-model で学習したときの大きさ */
const FINGER_SIZE = { width: 192, height: 256 };

/** 画像を縦横それぞれに合わせて縮め、RGB の順に面ごとに並べる。margin は周りに足す余白の割合 */
function toTensor(
	image: PixelImage,
	size: { width: number; height: number },
	scale: number,
	margin = 0,
): Float32Array {
	const source = new OffscreenCanvas(image.width, image.height);
	const target = new OffscreenCanvas(size.width, size.height);
	const from = source.getContext('2d');
	const to = target.getContext('2d', { willReadFrequently: true });
	if (!from || !to) throw new Error('画像を変換できません');
	from.putImageData(
		new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
		0,
		0,
	);
	to.imageSmoothingQuality = 'high';
	to.fillRect(0, 0, size.width, size.height);
	const [width, height] = [size.width / (1 + 2 * margin), size.height / (1 + 2 * margin)];
	to.drawImage(source, width * margin, height * margin, width, height);
	const { data } = to.getImageData(0, 0, size.width, size.height);
	const plane = size.width * size.height;
	const tensor = new Float32Array(plane * 3);
	for (let i = 0; i < plane; i++) {
		for (let c = 0; c < 3; c++) tensor[c * plane + i] = data[i * 4 + c] * scale;
	}
	return tensor;
}

/** モデルの出力（-1〜1）を、余白を除いたページでの割合に直す。保存しやすいよう 5 桁に丸める */
const toGrid = (values: Float32Array): CurveGrid =>
	Array.from(values, (value) => {
		const ratio = ((value + 1) / 2) * (1 + 2 * CURVE_MARGIN) - CURVE_MARGIN;
		return Math.round(ratio * 1e5) / 1e5;
	});

const getCurve = patient(() => loadModel(CURVE_MODEL_URL, CURVE_GRID_OUTPUT), WAIT_MS);
const getFinger = patient(() => loadModel(fingerUrl), WAIT_MS);

const unavailable = () => Promise.reject(new Error('モデルを使えません'));

/** 端末の中で動くモデルのうち、必要なものを用意する。用意できなかったモデルは、使うと失敗する */
export async function prepareModels(needs: {
	curve: boolean;
	finger: boolean;
}): Promise<PageModels> {
	const [curve, finger] = await Promise.all([
		needs.curve ? getCurve().catch(() => null) : null,
		needs.finger ? getFinger().catch(() => null) : null,
	]);
	return {
		async findCurve(page) {
			if (!curve) return unavailable();
			const { width, height } = CURVE_SIZE;
			const tensor = toTensor(page, CURVE_SIZE, 1 / 255, CURVE_MARGIN);
			return toGrid(await curve.run(tensor, height, width));
		},
		async findFingers(page) {
			if (!finger) return unavailable();
			const { width, height } = FINGER_SIZE;
			return {
				data: await finger.run(toTensor(page, FINGER_SIZE, 1), height, width),
				width,
				height,
			};
		},
	};
}
