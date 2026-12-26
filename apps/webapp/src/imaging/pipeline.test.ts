// @vitest-environment node
import { createRequire } from 'node:module';
import type { Mat } from '@techstark/opencv-js';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
	analyzeImage,
	applyCurve,
	applyTone,
	type CV,
	detectFingers,
	detectPageQuad,
	fillMask,
	findTables,
	renderPage,
	warpQuad,
} from './pipeline';
import { DEFAULT_CORRECTION, FULL_QUAD, type Quad } from './types';

let cv: CV;
const mats: Mat[] = [];

beforeAll(async () => {
	// 13MB の UMD ファイルなので、変換を通さず Node で直接読み込む
	cv = await createRequire(import.meta.url)('@techstark/opencv-js');
}, 30_000);

afterEach(() => {
	for (const mat of mats.splice(0)) mat.delete();
});

const rgba = (r: number, g = r, b = r) => new cv.Scalar(r, g, b, 255);

function canvas(w: number, h: number, shade: number): Mat {
	const mat = new cv.Mat(h, w, cv.CV_8UC4, rgba(shade));
	mats.push(mat);
	return mat;
}

function rect(mat: Mat, x: number, y: number, w: number, h: number, color = rgba(30)): void {
	cv.rectangle(mat, new cv.Point(x, y), new cv.Point(x + w, y + h), color, -1);
}

function textLines(mat: Mat, x: number, y: number, w: number, h: number): void {
	for (let top = y; top < y + h; top += 24) {
		for (let left = x; left < x + w; left += 14) rect(mat, left, top, 8, 10);
	}
}

/** 暗い机の上に、少し傾いた白い紙を置いた画像 */
function deskWithPaper(corners: [number, number][], w = 800, h = 1000): Mat {
	const mat = canvas(w, h, 70);
	const points = cv.matFromArray(4, 1, cv.CV_32SC2, corners.flat());
	cv.fillConvexPoly(mat, points, rgba(240));
	points.delete();
	return mat;
}

const pixel = (mat: Mat, x: number, y: number) => mat.ucharPtr(y, x)[0];

describe('detectPageQuad', () => {
	it('机の上の紙の四隅を見つける', () => {
		const corners: [number, number][] = [
			[120, 100],
			[660, 140],
			[700, 900],
			[90, 860],
		];
		const mat = deskWithPaper(corners);
		textLines(mat, 200, 220, 380, 500);

		const quad = detectPageQuad(cv, mat);

		expect(quad).not.toBeNull();
		quad?.forEach((p, i) => {
			expect(Math.abs(p.x * 800 - corners[i][0])).toBeLessThan(16);
			expect(Math.abs(p.y * 1000 - corners[i][1])).toBeLessThan(16);
		});
	});

	it('枠が写っていないときは null を返す', () => {
		expect(detectPageQuad(cv, canvas(600, 800, 235))).toBeNull();
	});
});

describe('analyzeImage', () => {
	it('枠を見つけられないと、全体を範囲にして確認を求める', () => {
		const result = analyzeImage(cv, canvas(600, 800, 235), false);

		expect(result.corners).toEqual(FULL_QUAD);
		expect(result.issues).toEqual([{ kind: 'frame' }]);
	});

	it('紙が画像の左端で切れていると、切れている辺を知らせる', () => {
		const mat = deskWithPaper([
			[0, 100],
			[650, 100],
			[650, 900],
			[0, 900],
		]);

		expect(analyzeImage(cv, mat, false).issues).toContainEqual({ kind: 'cut', sides: ['left'] });
	});

	it('見開きの綴じ目を文字のない帯から見つける', () => {
		const mat = canvas(1200, 800, 70);
		rect(mat, 60, 60, 1080, 680, rgba(240));
		textLines(mat, 120, 120, 420, 540);
		textLines(mat, 690, 120, 400, 540);

		const result = analyzeImage(cv, mat, true);

		expect(result.issues).toEqual([]);
		expect(result.splitRatio).toBeGreaterThan(0.46);
		expect(result.splitRatio).toBeLessThan(0.6);
	});
});

describe('findTables', () => {
	it('罫線の位置を返し、文字だけのページと枠だけの囲みは表とみなさない', () => {
		const table = canvas(800, 1000, 245);
		textLines(table, 80, 80, 600, 200);
		for (const y of [400, 480, 560, 640]) rect(table, 100, y, 600, 2);
		for (const x of [100, 300, 700]) rect(table, x, 400, 2, 240);
		const plain = canvas(800, 1000, 245);
		textLines(plain, 80, 80, 600, 700);
		cv.rectangle(plain, new cv.Point(50, 50), new cv.Point(750, 900), rgba(30), 2);

		const [found, ...rest] = findTables(cv, table);

		expect(rest).toEqual([]);
		expect(found.xs.map((x) => Math.round(x * 80))).toEqual([10, 30, 70]);
		expect(found.ys.map((y) => Math.round(y * 100))).toEqual([40, 48, 56, 64]);
		expect(findTables(cv, plain)).toEqual([]);
	});
});

describe('renderPage', () => {
	const quad: Quad = [
		{ x: 0.1, y: 0.1 },
		{ x: 0.9, y: 0.1 },
		{ x: 0.9, y: 0.9 },
		{ x: 0.1, y: 0.9 },
	];

	it('範囲を切り抜き、回転し、元画像は変えない', () => {
		const original = canvas(500, 1000, 200);
		const before = Uint8Array.from(original.data);

		const { page } = renderPage(cv, original, {
			corners: quad,
			split: null,
			correction: { ...DEFAULT_CORRECTION, rotation: 90 },
			mask: [{ x: 0.5, y: 0.5, r: 0.1 }],
			maxSide: 400,
			quality: 0.8,
			detectFingers: false,
		});
		mats.push(page);

		expect(page.cols).toBe(400);
		expect(page.rows).toBe(200);
		expect(original.data).toEqual(before);
	});
});

describe('applyTone', () => {
	it('影のある紙を均一な白に近づけ、文字は残す', () => {
		const mat = canvas(600, 600, 230);
		rect(mat, 0, 0, 300, 600, rgba(130));
		textLines(mat, 100, 100, 400, 400);

		applyTone(cv, mat, { ...DEFAULT_CORRECTION, sharpness: 0 });

		expect(Math.abs(pixel(mat, 40, 40) - pixel(mat, 560, 40))).toBeLessThan(12);
		expect(pixel(mat, 40, 40)).toBeGreaterThan(230);
		expect(pixel(mat, 103, 104)).toBeLessThan(90);
	});

	it('影を軽くしても、色のついた図と濃い図を白く飛ばさない', () => {
		const mat = canvas(600, 600, 230);
		rect(mat, 100, 100, 150, 150, rgba(210, 120, 90));
		rect(mat, 350, 100, 150, 150, rgba(50));

		applyTone(cv, mat, { ...DEFAULT_CORRECTION, sharpness: 0 });

		const [red, green, blue] = mat.ucharPtr(175, 175);
		expect(red - green).toBeGreaterThan(70);
		expect(green - blue).toBeGreaterThan(20);
		expect(pixel(mat, 425, 175)).toBeLessThan(80);
	});

	it('白黒では 0 と 255 だけになる', () => {
		const mat = canvas(300, 300, 210);
		textLines(mat, 40, 40, 200, 200);

		applyTone(cv, mat, { ...DEFAULT_CORRECTION, colorMode: 'bw' });

		const values = new Set(mat.data);
		expect([...values].sort((a, b) => a - b)).toEqual([0, 255]);
	});

	it('明るさを上げると明るくなる', () => {
		const mat = canvas(50, 50, 120);

		applyTone(cv, mat, {
			...DEFAULT_CORRECTION,
			removeShadow: false,
			sharpness: 0,
			brightness: 80,
		});

		expect(pixel(mat, 25, 25)).toBeGreaterThan(150);
	});
});

describe('applyCurve', () => {
	it('50 は何も変えず、値を動かすと中央の行だけ上下にずれる', () => {
		const mat = canvas(201, 200, 255);
		rect(mat, 0, 100, 201, 2);

		applyCurve(cv, mat, 50);
		expect(pixel(mat, 100, 101)).toBeLessThan(60);

		applyCurve(cv, mat, 100);
		expect(pixel(mat, 0, 101)).toBeLessThan(60);
		expect(pixel(mat, 100, 101)).toBeGreaterThan(200);
		expect(pixel(mat, 100, 89)).toBeLessThan(120);
	});
});

describe('指の候補', () => {
	const finger = () => new cv.Scalar(200, 145, 115, 255);

	it('端にかかった肌色の範囲を見つけ、文字に近いかを判定する', () => {
		const mat = canvas(600, 800, 240);
		textLines(mat, 60, 60, 470, 640);
		rect(mat, 480, 600, 120, 60, finger());

		const result = detectFingers(cv, mat);

		expect(result?.overText).toBe(true);
		expect(result?.dots.some((d) => d.x > 0.85 && Math.abs(d.y - 0.79) < 0.05)).toBe(true);
	});

	it('指のないページでは null を返す', () => {
		const mat = canvas(600, 800, 240);
		textLines(mat, 60, 60, 470, 640);

		expect(detectFingers(cv, mat)).toBeNull();
	});

	it('範囲を周囲の色で埋める', () => {
		const mat = canvas(600, 800, 240);
		rect(mat, 480, 600, 120, 60, finger());

		fillMask(cv, mat, [
			{ x: 0.85, y: 0.79, r: 0.09 },
			{ x: 0.95, y: 0.79, r: 0.09 },
		]);

		expect(mat.ucharPtr(630, 560)[2]).toBeGreaterThan(215);
	});
});

describe('warpQuad', () => {
	it('長辺の上限を守り、小さい画像は拡大しない', () => {
		const small = warpQuad(cv, canvas(300, 200, 100), FULL_QUAD, 1000);
		mats.push(small);

		expect(Math.max(small.cols, small.rows)).toBeLessThanOrEqual(300);
	});
});
