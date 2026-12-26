// @vitest-environment node
import { createRequire } from 'node:module';
import type { Mat } from '@techstark/opencv-js';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
	analyzeImage,
	applyCurve,
	applyGrid,
	applyTone,
	type CV,
	detectFingers,
	detectPageQuad,
	fillMask,
	findTables,
	renderPage,
	warpQuad,
} from './pipeline';
import {
	type CurveGrid,
	DEFAULT_CORRECTION,
	FULL_QUAD,
	GRID_COLS,
	GRID_ROWS,
	type PageModels,
	type Quad,
	type RenderRequest,
} from './types';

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

function gridOf(at: (x: number, y: number) => [number, number]): CurveGrid {
	const points = Array.from({ length: GRID_COLS * GRID_ROWS }, (_, i) =>
		at((i % GRID_COLS) / (GRID_COLS - 1), Math.floor(i / GRID_COLS) / (GRID_ROWS - 1)),
	);
	return [...points.map((p) => p[0]), ...points.map((p) => p[1])];
}

describe('applyGrid', () => {
	const bend = (x: number) => 0.05 * Math.sin(Math.PI * x);
	/** 弓なりに曲がった線と、それをまっすぐに直す格子 */
	const curved = () => {
		const mat = canvas(300, 400, 255);
		for (let x = 0; x < 300; x++) rect(mat, x, Math.round((0.5 + bend(x / 299)) * 399), 1, 2);
		return mat;
	};
	const grid = gridOf((x, y) => [x, Math.min(1, y + bend(x))]);
	const lineAt = (mat: Mat, x: number) => {
		const column = Array.from({ length: mat.rows }, (_, y) => pixel(mat, x, y));
		return column.indexOf(Math.min(...column));
	};

	it('格子どおりに直すと、曲がった線がまっすぐになる', () => {
		const mat = curved();
		expect(lineAt(mat, 150) - lineAt(mat, 5)).toBeGreaterThan(15);

		applyGrid(cv, mat, grid, 100);

		expect(Math.abs(lineAt(mat, 150) - lineAt(mat, 5))).toBeLessThanOrEqual(2);
	});

	it('強さを半分にすると、曲がりが半分残る', () => {
		const mat = curved();

		applyGrid(cv, mat, grid, 50);

		const rest = lineAt(mat, 150) - lineAt(mat, 5);
		expect(rest).toBeGreaterThan(6);
		expect(rest).toBeLessThan(13);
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

	const request: RenderRequest = {
		corners: FULL_QUAD,
		split: null,
		correction: DEFAULT_CORRECTION,
		grid: null,
		mask: [],
		repaired: null,
		maxSide: 400,
		quality: 0.8,
		detectFingers: false,
	};
	const broken: PageModels = {
		findCurve: () => Promise.reject(new Error('読み込めません')),
		findFingers: () => Promise.reject(new Error('読み込めません')),
	};

	it('範囲を切り抜き、回転し、元画像は変えない', async () => {
		const original = canvas(500, 1000, 200);
		const before = Uint8Array.from(original.data);

		const { page } = await renderPage(
			cv,
			original,
			{
				...request,
				corners: quad,
				correction: { ...DEFAULT_CORRECTION, rotation: 90 },
				mask: [{ x: 0.5, y: 0.5, r: 0.1 }],
			},
			broken,
		);
		mats.push(page);

		expect(page.cols).toBe(400);
		expect(page.rows).toBe(200);
		expect(original.data).toEqual(before);
	});

	const bookPage = { ...request, correction: { ...DEFAULT_CORRECTION, autoCurve: 100 } };

	it('格子を求めて返し、次からは同じ格子を使う', async () => {
		const original = canvas(200, 300, 230);
		const grid = gridOf((x, y) => [x, y]);
		const first = await renderPage(cv, original, bookPage, {
			...broken,
			findCurve: async () => grid,
		});
		const second = await renderPage(cv, original, { ...bookPage, grid }, broken);
		mats.push(first.page, second.page);

		expect(first).toMatchObject({ grid, curveFailure: null });
		expect(second).toMatchObject({ grid, curveFailure: null });
	});

	it('モデルを読み込めなくても、ほかの補正を終えて理由を返す', async () => {
		const original = canvas(600, 800, 240);
		rect(original, 480, 600, 120, 60, new cv.Scalar(200, 145, 115, 255));

		const result = await renderPage(cv, original, { ...bookPage, detectFingers: true }, broken);
		mats.push(result.page);

		expect(result).toMatchObject({ grid: null, curveFailure: 'model' });
		expect(result.finger).not.toBeNull();
	});

	it('紙面を大きく欠く格子は使わない', async () => {
		const result = await renderPage(cv, canvas(200, 300, 230), bookPage, {
			...broken,
			findCurve: async () => gridOf((x, y) => [0.3 + x * 0.4, y]),
		});
		mats.push(result.page);

		expect(result).toMatchObject({ grid: null, curveFailure: 'failed' });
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

	it('自動調整で、暗くて薄いページの紙を明るく、文字を濃くする', () => {
		const mat = canvas(400, 400, 190);
		for (let y = 40; y < 360; y += 24) rect(mat, 40, y, 320, 8, rgba(100));
		const tone = { ...DEFAULT_CORRECTION, removeShadow: false, sharpness: 0 };

		applyTone(cv, mat, tone);

		expect(pixel(mat, 10, 10)).toBeGreaterThan(235);
		expect(pixel(mat, 200, 44)).toBeLessThan(115);
		expect(pixel(mat, 10, 10) - pixel(mat, 200, 44)).toBeGreaterThan(130);
	});

	it('自動調整で、文字のない紙のざらつきを強めない', () => {
		const mat = canvas(200, 200, 235);
		rect(mat, 50, 50, 60, 60, rgba(228));

		applyTone(cv, mat, { ...DEFAULT_CORRECTION, removeShadow: false, sharpness: 0 });

		expect(pixel(mat, 10, 10) - pixel(mat, 80, 80)).toBeLessThanOrEqual(8);
	});

	it('明るさを上げると明るくなる', () => {
		const mat = canvas(50, 50, 120);

		applyTone(cv, mat, {
			...DEFAULT_CORRECTION,
			autoTone: false,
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

	it('モデルの判断があれば、肌色の図ではなくその範囲を候補にする', () => {
		const mat = canvas(600, 800, 240);
		rect(mat, 480, 600, 120, 60, finger());
		const data = new Float32Array(192 * 256);
		for (let y = 100; y < 130; y++) data.fill(0.9, y * 192, y * 192 + 40);

		const result = detectFingers(cv, mat, { data, width: 192, height: 256 });

		expect(result?.dots.length).toBeGreaterThan(0);
		expect(result?.dots.every((d) => d.x < 0.3 && d.y > 0.35 && d.y < 0.56)).toBe(true);
	});

	it('範囲に文字のような模様を作らず、修復画像があればそれを使う', () => {
		const dots = [{ x: 0.5, y: 0.5, r: 0.12 }];
		const [mat, other] = [canvas(600, 800, 240), canvas(600, 800, 240)];
		for (const target of [mat, other]) textLines(target, 60, 60, 470, 640);

		fillMask(cv, mat, dots);
		fillMask(cv, other, dots, canvas(300, 400, 77));

		const inside = Array.from({ length: 60 }, (_, i) => pixel(mat, 270 + i, 400));
		expect(Math.min(...inside)).toBeGreaterThan(225);
		expect(pixel(other, 300, 400)).toBe(77);
		expect(pixel(other, 30, 30)).toBe(240);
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
