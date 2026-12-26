import type cvModule from '@techstark/opencv-js';
import type { Mat } from '@techstark/opencv-js';
import { cutSides, insetQuad, isConvexQuad, orderQuad, splitQuad } from './geometry';
import {
	type AnalyzeResult,
	type CorrectionParameters,
	FULL_QUAD,
	type MaskDot,
	type PageIssue,
	type Quad,
	type RenderRequest,
	type Table,
} from './types';

export type CV = typeof cvModule;

/** Mat は自動で解放されないため、使い終わりにまとめて解放する */
function scoped<T>(run: (keep: <M extends { delete(): void }>(m: M) => M) => T): T {
	const owned: { delete(): void }[] = [];
	try {
		return run((m) => {
			owned.push(m);
			return m;
		});
	} finally {
		for (const m of owned) m.delete();
	}
}

function resizeToMax(cv: CV, src: Mat, maxSide: number): Mat {
	const scale = Math.min(1, maxSide / Math.max(src.cols, src.rows));
	const dst = new cv.Mat();
	const size = new cv.Size(
		Math.max(1, Math.round(src.cols * scale)),
		Math.max(1, Math.round(src.rows * scale)),
	);
	cv.resize(src, dst, size, 0, 0, cv.INTER_AREA);
	return dst;
}

function toGray(cv: CV, rgba: Mat): Mat {
	const gray = new cv.Mat();
	cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY);
	return gray;
}

/** 輪郭からページらしい四角形を探す。見つからなければ null */
export function detectPageQuad(cv: CV, rgba: Mat): Quad | null {
	return scoped((keep) => {
		const small = keep(resizeToMax(cv, rgba, 640));
		const gray = keep(toGray(cv, small));
		cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
		const kernel = keep(cv.Mat.ones(5, 5, cv.CV_8U));

		const edges = keep(new cv.Mat());
		cv.Canny(gray, edges, 40, 120);
		cv.dilate(edges, edges, kernel);
		const bright = keep(new cv.Mat());
		cv.threshold(gray, bright, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
		cv.morphologyEx(bright, bright, cv.MORPH_CLOSE, kernel);

		const total = small.cols * small.rows;
		let best: { quad: Quad; score: number } | null = null;

		for (const binary of [edges, bright]) {
			const contours = keep(new cv.MatVector());
			const hierarchy = keep(new cv.Mat());
			cv.findContours(binary, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
			for (let i = 0; i < contours.size(); i++) {
				const contour = keep(contours.get(i));
				const area = cv.contourArea(contour);
				if (area < total * 0.12) continue;
				const hull = keep(new cv.Mat());
				cv.convexHull(contour, hull);
				const hullArea = cv.contourArea(hull);
				const perimeter = cv.arcLength(hull, true);
				for (const epsilon of [0.02, 0.035, 0.05, 0.08]) {
					const approx = keep(new cv.Mat());
					cv.approxPolyDP(hull, approx, epsilon * perimeter, true);
					if (approx.rows !== 4) continue;
					const points = [0, 1, 2, 3].map((k) => ({
						x: approx.data32S[k * 2] / (small.cols - 1),
						y: approx.data32S[k * 2 + 1] / (small.rows - 1),
					}));
					const quad = orderQuad(points);
					const quadArea = cv.contourArea(approx);
					// 画像全体と同じ大きさは、枠が写っていないのと同じ
					if (!isConvexQuad(quad) || quadArea > total * 0.97) break;
					// 机の模様などを拾った、四角形に合わない輪郭は点を下げる
					const score = quadArea * (area / hullArea) * Math.min(1, hullArea / quadArea);
					if (!best || score > best.score) best = { quad, score };
					break;
				}
			}
		}
		if (!best || cutSides(best.quad).length >= 3) return null;
		return best.quad;
	});
}

/** 輪郭を太らせて探すため、枠は実際より外側に見つかる。その分（長辺比） */
const EDGE_INSET = 5 / 640;

/** 四角形の範囲を、正面から見た長方形に直す */
export function warpQuad(cv: CV, src: Mat, quad: Quad, maxSide: number): Mat {
	return scoped((keep) => {
		const pts = quad.map((p) => ({ x: p.x * (src.cols - 1), y: p.y * (src.rows - 1) }));
		const length = (a: number, b: number) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
		const width = Math.max(length(0, 1), length(3, 2), 1);
		const height = Math.max(length(0, 3), length(1, 2), 1);
		const scale = Math.min(1, maxSide / Math.max(width, height));
		const w = Math.max(1, Math.round(width * scale));
		const h = Math.max(1, Math.round(height * scale));
		const from = keep(
			cv.matFromArray(
				4,
				1,
				cv.CV_32FC2,
				pts.flatMap((p) => [p.x, p.y]),
			),
		);
		const to = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w - 1, 0, w - 1, h - 1, 0, h - 1]));
		const matrix = keep(cv.getPerspectiveTransform(from, to));
		const dst = new cv.Mat();
		cv.warpPerspective(
			src,
			dst,
			matrix,
			new cv.Size(w, h),
			scale < 0.6 ? cv.INTER_AREA : cv.INTER_LINEAR,
			cv.BORDER_REPLICATE,
			new cv.Scalar(),
		);
		return dst;
	});
}

function inkMask(cv: CV, gray: Mat): Mat {
	const ink = new cv.Mat();
	cv.adaptiveThreshold(gray, ink, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, 31, 15);
	return ink;
}

/** 見開きの綴じ目を、中央付近で文字がない帯として探す */
function findGutter(cv: CV, spread: Mat): { ratio: number; confident: boolean } {
	return scoped((keep) => {
		const small = keep(resizeToMax(cv, spread, 600));
		const ink = keep(inkMask(cv, keep(toGray(cv, small))));
		// 切り抜きの誤差で残る机の影を拾わないよう、上下の端は見ない
		const top = Math.round(ink.rows * 0.05);
		const bottom = ink.rows - top;
		const density = Array.from({ length: ink.cols }, (_, x) => {
			let sum = 0;
			for (let y = top; y < bottom; y++) sum += ink.data[y * ink.cols + x] ? 1 : 0;
			return sum / (bottom - top);
		});
		const from = Math.round(ink.cols * 0.35);
		const to = Math.round(ink.cols * 0.65);
		let best = { start: 0, length: 0 };
		for (let x = from, start = from; x <= to; x++) {
			// 綴じ目の影は細い縦線になるので、ほぼ全面が黒い列も帯に含める
			const blank = x < to && (density[x] < 0.012 || density[x] > 0.6);
			if (!blank) {
				if (x - start > best.length) best = { start, length: x - start };
				start = x + 1;
			}
		}
		const confident = best.length >= ink.cols * 0.02 && best.length < (to - from) * 0.95;
		if (!confident) return { ratio: 0.5, confident };
		const band = density.slice(best.start, best.start + best.length);
		const line = band.findIndex((d) => d > 0.6);
		const x = best.start + (line >= 0 ? line : best.length / 2);
		return { ratio: x / ink.cols, confident };
	});
}

/** 撮影した画像を調べ、切り抜く範囲と確認が必要な点を返す */
export function analyzeImage(cv: CV, rgba: Mat, spread: boolean): AnalyzeResult {
	const quad = detectPageQuad(cv, rgba);
	const inset = EDGE_INSET * Math.max(rgba.cols, rgba.rows);
	const corners = quad
		? insetQuad(quad, { x: inset / rgba.cols, y: inset / rgba.rows })
		: FULL_QUAD;
	const issues: PageIssue[] = [];
	if (!quad) issues.push({ kind: 'frame' });
	const sides = quad ? cutSides(quad) : [];
	if (sides.length > 0) issues.push({ kind: 'cut', sides });

	let splitRatio = 0.5;
	if (spread) {
		const warped = warpQuad(cv, rgba, corners, 800);
		const gutter = findGutter(cv, warped);
		warped.delete();
		splitRatio = gutter.ratio;
		if (!gutter.confident) issues.push({ kind: 'split' });
	}
	return { corners, splitRatio, issues };
}

/** 行の上下の反りを、中央が最大になる弓形のずらしで手動補正する */
export function applyCurve(cv: CV, src: Mat, curve: number): void {
	if (curve === 50) return;
	scoped((keep) => {
		const { cols, rows } = src;
		const amount = ((curve - 50) / 50) * rows * 0.06;
		const mapX = keep(new cv.Mat(rows, cols, cv.CV_32FC1));
		const mapY = keep(new cv.Mat(rows, cols, cv.CV_32FC1));
		const shift = Float32Array.from({ length: cols }, (_, x) => {
			const t = (2 * x) / Math.max(1, cols - 1) - 1;
			return amount * (1 - t * t);
		});
		for (let y = 0; y < rows; y++) {
			for (let x = 0; x < cols; x++) {
				mapX.data32F[y * cols + x] = x;
				mapY.data32F[y * cols + x] = y + shift[x];
			}
		}
		const dst = keep(new cv.Mat());
		cv.remap(src, dst, mapX, mapY, cv.INTER_LINEAR, cv.BORDER_REPLICATE, new cv.Scalar());
		dst.copyTo(src);
	});
}

/**
 * ページの端にかかった指の候補を、肌の色で探す。
 * 指検出 AI は未確定（要件定義 3.5）のため、差し替えるまでの暫定処理。
 * 結果は必ず利用者が確認し、自動では消さない。
 */
export function detectFingers(cv: CV, page: Mat): { dots: MaskDot[]; overText: boolean } | null {
	return scoped((keep) => {
		const small = keep(resizeToMax(cv, page, 400));
		const { cols, rows } = small;
		const rgb = keep(new cv.Mat());
		cv.cvtColor(small, rgb, cv.COLOR_RGBA2RGB);
		const ycc = keep(new cv.Mat());
		cv.cvtColor(rgb, ycc, cv.COLOR_RGB2YCrCb);

		const histogram = new Uint32Array(256);
		for (let i = 1; i < ycc.data.length; i += 3) histogram[ycc.data[i]]++;
		let medianCr = 0;
		for (let seen = 0; medianCr < 255 && seen < (cols * rows) / 2; medianCr++) {
			seen += histogram[medianCr];
		}

		const low = keep(
			new cv.Mat(rows, cols, ycc.type(), new cv.Scalar(60, Math.max(138, medianCr + 8), 77, 0)),
		);
		const high = keep(new cv.Mat(rows, cols, ycc.type(), new cv.Scalar(250, 180, 130, 255)));
		const skin = keep(new cv.Mat());
		cv.inRange(ycc, low, high, skin);
		const kernel = keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(7, 7)));
		cv.morphologyEx(skin, skin, cv.MORPH_OPEN, kernel);
		cv.morphologyEx(skin, skin, cv.MORPH_CLOSE, kernel);
		// 紙や机が肌に近い色のときは判断できない
		if (cv.countNonZero(skin) > cols * rows * 0.25) return null;

		const labels = keep(new cv.Mat());
		const stats = keep(new cv.Mat());
		const centroids = keep(new cv.Mat());
		const count = cv.connectedComponentsWithStats(skin, labels, stats, centroids);
		const fingers = new Set<number>();
		for (let i = 1; i < count; i++) {
			const [x, y, w, h, area] = stats.data32S.subarray(i * 5, i * 5 + 5);
			const touchesEdge = x <= 2 || y <= 2 || x + w >= cols - 2 || y + h >= rows - 2;
			const share = area / (cols * rows);
			if (touchesEdge && share > 0.003 && share < 0.15 && area > w * h * 0.3) fingers.add(i);
		}
		if (fingers.size === 0) return null;

		const mask = keep(cv.Mat.zeros(rows, cols, cv.CV_8UC1));
		for (let i = 0; i < mask.data.length; i++) {
			if (fingers.has(labels.data32S[i])) mask.data[i] = 255;
		}
		const step = Math.max(4, Math.round(cols * 0.03));
		const dots: MaskDot[] = [];
		for (let y = 0; y < rows + step; y += step) {
			for (let x = 0; x < cols + step; x += step) {
				const px = Math.min(cols - 1, x);
				const py = Math.min(rows - 1, y);
				if (mask.data[py * cols + px]) {
					dots.push({ x: px / cols, y: py / rows, r: (step * 1.3) / cols });
				}
			}
		}
		if (dots.length === 0) return null;

		// 指のすぐ周りに文字があれば、隠れた文字がある疑いがある
		const ring = keep(new cv.Mat());
		cv.dilate(mask, ring, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(41, 41))));
		const inner = keep(new cv.Mat());
		cv.dilate(mask, inner, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(11, 11))));
		const ink = keep(inkMask(cv, keep(toGray(cv, small))));
		let ringPixels = 0;
		let inkPixels = 0;
		for (let i = 0; i < ring.data.length; i++) {
			if (!ring.data[i] || inner.data[i]) continue;
			ringPixels++;
			if (ink.data[i]) inkPixels++;
		}
		return { dots, overText: ringPixels > 0 && inkPixels / ringPixels > 0.015 };
	});
}

/**
 * 指定した範囲を周囲の色で埋める。
 * 修復 AI は未確定（要件定義 3.5）のため、差し替えるまでの暫定処理。文字は復元できない。
 */
export function fillMask(cv: CV, page: Mat, dots: MaskDot[]): void {
	if (dots.length === 0) return;
	scoped((keep) => {
		const small = keep(resizeToMax(cv, page, 900));
		const rgb = keep(new cv.Mat());
		cv.cvtColor(small, rgb, cv.COLOR_RGBA2RGB);
		const drawMask = (target: Mat) => {
			for (const d of dots) {
				cv.circle(
					target,
					new cv.Point(Math.round(d.x * target.cols), Math.round(d.y * target.rows)),
					Math.max(1, Math.round(d.r * target.cols)),
					new cv.Scalar(255),
					-1,
				);
			}
		};
		const smallMask = keep(cv.Mat.zeros(small.rows, small.cols, cv.CV_8UC1));
		drawMask(smallMask);
		const filled = keep(new cv.Mat());
		cv.inpaint(rgb, smallMask, filled, 5, cv.INPAINT_TELEA);
		const patch = keep(new cv.Mat());
		cv.resize(filled, patch, new cv.Size(page.cols, page.rows), 0, 0, cv.INTER_LINEAR);
		cv.cvtColor(patch, patch, cv.COLOR_RGB2RGBA);
		const mask = keep(cv.Mat.zeros(page.rows, page.cols, cv.CV_8UC1));
		drawMask(mask);
		patch.copyTo(page, mask);
	});
}

function applyLut(cv: CV, image: Mat, fn: (v: number) => number): void {
	const lut = new cv.Mat(1, 256, cv.CV_8UC1);
	for (let i = 0; i < 256; i++) lut.data[i] = Math.max(0, Math.min(255, Math.round(fn(i))));
	cv.LUT(image, lut, image);
	lut.delete();
}

/** 影とみなす明るさの下限（紙の明るさに対する比）と、色みの違いの上限。検証前の暫定値 */
const SHADOW_MIN_LIGHT = 0.4;
const SHADOW_MAX_TINT = 0.1;

/**
 * 紙と色みが違うか、影にしては暗すぎる場所は図や写真とみなし、紙と同じ明るさの扱いにする。
 * 無彩色の淡い図は影と見分けられない。
 */
function keepFigures(rgb: Uint8Array): void {
	const light = (i: number) => (rgb[i] + rgb[i + 1] + rgb[i + 2]) / 3;
	const histogram = new Uint32Array(256);
	for (let i = 0; i < rgb.length; i += 3) histogram[Math.round(light(i))]++;
	let paperLight = 255;
	for (let rest = rgb.length / 3 / 10; paperLight > 1; paperLight--) {
		rest -= histogram[paperLight];
		if (rest <= 0) break;
	}
	const paper = [0, 0, 0];
	let count = 0;
	for (let i = 0; i < rgb.length; i += 3) {
		if (light(i) < paperLight - 1) continue;
		for (let c = 0; c < 3; c++) paper[c] += rgb[i + c];
		count++;
	}
	const [r, g, b] = paper.map((sum) => sum / count);
	for (let i = 0; i < rgb.length; i += 3) {
		const level = light(i) / paperLight;
		const tint = Math.max(
			...[r, g, b].map((value, c) =>
				Math.abs(rgb[i + c] / Math.max(1, light(i)) - value / paperLight),
			),
		);
		if (level < SHADOW_MIN_LIGHT || tint > SHADOW_MAX_TINT) rgb.set([r, g, b], i);
	}
}

function flattenLight(cv: CV, rgb: Mat): void {
	scoped((keep) => {
		// 文字を消した紙の明るさを推定し、それで割って影と照明ムラをならす
		const background = keep(resizeToMax(cv, rgb, 400));
		cv.dilate(background, background, keep(cv.Mat.ones(9, 9, cv.CV_8U)));
		cv.medianBlur(background, background, 21);
		keepFigures(background.data);
		cv.GaussianBlur(background, background, new cv.Size(9, 9), 0);
		cv.resize(background, background, new cv.Size(rgb.cols, rgb.rows), 0, 0, cv.INTER_LINEAR);
		cv.divide(rgb, background, rgb, 250);
	});
}

/** 色・明るさなどの補正。RGBA を受け取り、RGBA で返す */
export function applyTone(cv: CV, page: Mat, c: CorrectionParameters): void {
	scoped((keep) => {
		const rgb = keep(new cv.Mat());
		cv.cvtColor(page, rgb, cv.COLOR_RGBA2RGB);
		if (c.removeShadow) flattenLight(cv, rgb);
		if (c.denoise) cv.medianBlur(rgb, rgb, 3);
		if (c.reduceBleed) applyLut(cv, rgb, (v) => (v > 170 ? 170 + (v - 170) * 1.9 : v));
		if (c.brightness !== 50 || c.contrast !== 50) {
			const gain = 1 + (c.contrast - 50) / 62.5;
			const offset = (c.brightness - 50) * 1.6;
			applyLut(cv, rgb, (v) => (v - 128) * gain + 128 + offset);
		}
		if (c.sharpness > 0) {
			const blurred = keep(new cv.Mat());
			cv.GaussianBlur(rgb, blurred, new cv.Size(0, 0), 1.5);
			const amount = c.sharpness / 80;
			cv.addWeighted(rgb, 1 + amount, blurred, -amount, 0, rgb);
		}
		if (c.colorMode === 'color') {
			cv.cvtColor(rgb, page, cv.COLOR_RGB2RGBA);
			return;
		}
		const gray = keep(new cv.Mat());
		cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
		if (c.colorMode === 'bw') {
			const block = Math.max(15, Math.round(Math.max(gray.cols, gray.rows) / 40)) | 1;
			cv.adaptiveThreshold(
				gray,
				gray,
				255,
				cv.ADAPTIVE_THRESH_GAUSSIAN_C,
				cv.THRESH_BINARY,
				block,
				14,
			);
		}
		cv.cvtColor(gray, page, cv.COLOR_GRAY2RGBA);
	});
}

/** 罫線の位置をまとめる。close より近いものは同じ線とみなす */
function mergePositions(hits: number[], close: number): number[] {
	const groups: number[][] = [];
	for (const at of hits) {
		const last = groups.at(-1);
		if (last && at - last[last.length - 1] <= close) last.push(at);
		else groups.push([at]);
	}
	return groups.map((group) => (group[0] + group[group.length - 1]) / 2);
}

/** 縦横の罫線で 2 行 2 列以上に区切られた範囲を、表とみなす。左右の端の線はなくてもよい */
export function findTables(cv: CV, rgba: Mat): Table[] {
	return scoped((keep) => {
		const small = keep(resizeToMax(cv, rgba, 1200));
		const { cols, rows } = small;
		const ink = keep(inkMask(cv, keep(toGray(cv, small))));
		const lines = (width: number, height: number) => {
			const found = keep(new cv.Mat());
			const kernel = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(width, height)));
			cv.morphologyEx(ink, found, cv.MORPH_OPEN, kernel);
			return found;
		};
		const across = lines(Math.max(30, Math.round(cols / 16)), 1);
		const down = lines(1, Math.max(24, Math.round(rows / 45)));
		const both = keep(new cv.Mat());
		cv.bitwise_or(across, down, both);
		cv.dilate(both, both, keep(cv.Mat.ones(5, 5, cv.CV_8U)));
		// 線のわずかな傾きを許すため、太らせてから数える
		cv.dilate(across, across, keep(cv.Mat.ones(5, 1, cv.CV_8U)));
		cv.dilate(down, down, keep(cv.Mat.ones(1, 5, cv.CV_8U)));

		const labels = keep(new cv.Mat());
		const stats = keep(new cv.Mat());
		const centroids = keep(new cv.Mat());
		const count = cv.connectedComponentsWithStats(both, labels, stats, centroids);
		const tables: Table[] = [];
		for (let i = 1; i < count; i++) {
			const [x, y, w, h] = stats.data32S.subarray(i * 5, i * 5 + 5);
			if (w < cols * 0.15 || h < rows * 0.03) continue;
			/** 範囲の長さの半分以上に引かれた線だけを、区切りとして数える */
			const positions = (
				mask: Mat,
				along: number,
				length: number,
				at: (p: number, q: number) => number,
			) => {
				const hits: number[] = [];
				for (let p = 0; p < along; p++) {
					let filled = 0;
					for (let q = 0; q < length; q++) if (mask.data[at(p, q)]) filled++;
					if (filled > length * 0.5) hits.push(p);
				}
				return mergePositions(hits, 6);
			};
			const ys = positions(across, h, w, (p, q) => (y + p) * cols + x + q);
			const xs = positions(down, w, h, (p, q) => (y + q) * cols + x + p);
			if (xs.length === 0 || ys.length < 3) continue;
			if (xs[0] > w * 0.05) xs.unshift(0);
			if (xs[xs.length - 1] < w * 0.95) xs.push(w);
			if (xs.length < 3) continue;
			tables.push({ xs: xs.map((p) => (x + p) / cols), ys: ys.map((p) => (y + p) / rows) });
		}
		return tables;
	});
}

/** 元画像と補正値から、表示・出力用の画像を作る。元画像は変更しない */
export function renderPage(
	cv: CV,
	original: Mat,
	request: RenderRequest,
): { page: Mat; finger: { dots: MaskDot[]; overText: boolean } | null } {
	const quad = splitQuad(request.corners, request.split);
	const page = warpQuad(cv, original, quad, request.maxSide);
	try {
		applyCurve(cv, page, request.correction.curve);
		const finger = request.detectFingers ? detectFingers(cv, page) : null;
		fillMask(cv, page, request.mask);
		applyTone(cv, page, request.correction);
		const rotate = {
			90: cv.ROTATE_90_CLOCKWISE,
			180: cv.ROTATE_180,
			270: cv.ROTATE_90_COUNTERCLOCKWISE,
		};
		if (request.correction.rotation !== 0) {
			cv.rotate(page, page, rotate[request.correction.rotation]);
		}
		return { page, finger };
	} catch (error) {
		page.delete();
		throw error;
	}
}
