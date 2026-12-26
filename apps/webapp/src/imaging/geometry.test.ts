import { describe, expect, it } from 'vitest';
import {
	cutSides,
	insetQuad,
	isConvexQuad,
	maskBounds,
	orderQuad,
	rotatePoint,
	splitQuad,
	unrotatePoint,
} from './geometry';
import { FULL_QUAD, type Quad } from './types';

describe('orderQuad', () => {
	it('順不同の 4 点を左上・右上・右下・左下に並べる', () => {
		const quad = orderQuad([
			{ x: 0.9, y: 0.8 },
			{ x: 0.1, y: 0.1 },
			{ x: 0.2, y: 0.9 },
			{ x: 0.8, y: 0.2 },
		]);

		expect(quad).toEqual([
			{ x: 0.1, y: 0.1 },
			{ x: 0.8, y: 0.2 },
			{ x: 0.9, y: 0.8 },
			{ x: 0.2, y: 0.9 },
		]);
	});
});

describe('splitQuad', () => {
	it('左右のページを分割位置で分ける', () => {
		const left = splitQuad(FULL_QUAD, { side: 'left', ratio: 0.4 });
		const right = splitQuad(FULL_QUAD, { side: 'right', ratio: 0.4 });

		expect(left[1]).toEqual({ x: 0.4, y: 0 });
		expect(right[0]).toEqual({ x: 0.4, y: 0 });
		expect(right[2]).toEqual({ x: 1, y: 1 });
	});
});

describe('cutSides', () => {
	it('画像の端に接した辺だけを返す', () => {
		const quad: Quad = [
			{ x: 0, y: 0.1 },
			{ x: 0.9, y: 0.1 },
			{ x: 0.9, y: 0.9 },
			{ x: 0.002, y: 0.9 },
		];

		expect(cutSides(quad)).toEqual(['left']);
	});
});

describe('isConvexQuad', () => {
	it('交差した四角形を不正とする', () => {
		expect(isConvexQuad(FULL_QUAD)).toBe(true);
		expect(isConvexQuad([FULL_QUAD[1], FULL_QUAD[0], FULL_QUAD[2], FULL_QUAD[3]])).toBe(false);
	});
});

describe('回転した座標の変換', () => {
	it.each([0, 90, 180, 270] as const)('%d 度の変換を往復すると元に戻る', (rotation) => {
		const p = { x: 0.2, y: 0.7 };
		const back = unrotatePoint(rotatePoint(p, rotation), rotation);

		expect(back.x).toBeCloseTo(p.x);
		expect(back.y).toBeCloseTo(p.y);
	});

	it('左上は時計回りに 90 度回すと右上へ移る', () => {
		expect(rotatePoint({ x: 0, y: 0 }, 90)).toEqual({ x: 1, y: 0 });
	});
});

describe('maskBounds', () => {
	it('縦横比を考えて円を囲む範囲を返す', () => {
		const bounds = maskBounds([{ x: 0.5, y: 0.5, r: 0.1 }], 0.5);

		expect(bounds.left).toBeCloseTo(0.4);
		expect(bounds.top).toBeCloseTo(0.45);
	});
});

describe('insetQuad', () => {
	it('内側へ寄せるが、画像の端に接した辺は動かさない', () => {
		const quad: Quad = [
			{ x: 0, y: 0.2 },
			{ x: 0.8, y: 0.2 },
			{ x: 0.8, y: 0.8 },
			{ x: 0, y: 0.8 },
		];
		const inset = insetQuad(quad, { x: 0.1, y: 0.1 });
		expect(inset.map((p) => p.x)).toEqual([0, expect.closeTo(0.7), expect.closeTo(0.7), 0]);
		expect(inset.map((p) => p.y)).toEqual([0.3, 0.3, 0.7, 0.7].map((v) => expect.closeTo(v)));
	});
});
