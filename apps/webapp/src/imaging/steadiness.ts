/** 自動撮影の合図とぶれの判定。しきい値は実機での検証前の暫定値 */
const HOLD_MS = 1200;
const STILL_DIFFERENCE = 4;
const CHANGED_DIFFERENCE = 8;
const MIN_SHARPNESS = 40;
const GRID = 32;

const luma = ({ data }: ImageData, at: number) =>
	data[at] * 0.299 + data[at + 1] * 0.587 + data[at + 2] * 0.114;

/** 映像を粗いマス目の明るさに縮める */
function signature(frame: ImageData): Float32Array {
	const cells = new Float32Array(GRID * GRID);
	const counts = new Float32Array(GRID * GRID);
	for (let y = 0; y < frame.height; y += 2) {
		for (let x = 0; x < frame.width; x += 2) {
			const cell =
				Math.floor((y / frame.height) * GRID) * GRID + Math.floor((x / frame.width) * GRID);
			cells[cell] += luma(frame, (y * frame.width + x) * 4);
			counts[cell] += 1;
		}
	}
	return cells.map((sum, i) => sum / Math.max(1, counts[i]));
}

const difference = (a: Float32Array, b: Float32Array) =>
	a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;

/** ページが止まったら 1 回だけ true を返す。次は映像が変わるまで待つ */
export function createSteadyDetector() {
	let previous: Float32Array | null = null;
	let taken: Float32Array | null = null;
	let since: number | null = null;
	return {
		update(frame: ImageData, hasPage: boolean, now: number): boolean {
			const current = signature(frame);
			const still = previous !== null && difference(current, previous) < STILL_DIFFERENCE;
			previous = current;
			if (taken && difference(current, taken) > CHANGED_DIFFERENCE) taken = null;
			if (!still || !hasPage || taken) {
				since = null;
				return false;
			}
			since ??= now;
			if (now - since < HOLD_MS) return false;
			taken = current;
			since = null;
			return true;
		},
		/** 手で撮ったときに、同じページを自動で撮り直さないようにする */
		markTaken() {
			taken = previous;
			since = null;
		},
	};
}

/** 輪郭の強さのばらつきが小さければ、ぶれているとみなす */
export function isBlurry(frame: ImageData): boolean {
	const { width, height } = frame;
	let sum = 0;
	let squares = 0;
	let count = 0;
	for (let y = 1; y < height - 1; y++) {
		for (let x = 1; x < width - 1; x++) {
			const at = (y * width + x) * 4;
			const value =
				luma(frame, at - 4) +
				luma(frame, at + 4) +
				luma(frame, at - width * 4) +
				luma(frame, at + width * 4) -
				4 * luma(frame, at);
			sum += value;
			squares += value * value;
			count += 1;
		}
	}
	return squares / count - (sum / count) ** 2 < MIN_SHARPNESS;
}
