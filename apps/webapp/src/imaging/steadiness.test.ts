import { describe, expect, it } from 'vitest';
import { createSteadyDetector, isBlurry } from './steadiness';

function frame(paint: (x: number, y: number) => number): ImageData {
	const size = 64;
	const data = new Uint8ClampedArray(size * size * 4);
	for (let i = 0; i < size * size; i++) {
		data.fill(paint(i % size, Math.floor(i / size)), i * 4, i * 4 + 3);
	}
	return { data, width: size, height: size, colorSpace: 'srgb' } as ImageData;
}

describe('createSteadyDetector', () => {
	const pageA = frame((x) => (x < 32 ? 200 : 100));
	const pageB = frame((x) => (x < 32 ? 100 : 200));

	it('止まったページを 1 回だけ撮り、変わったら次を撮る', () => {
		const detector = createSteadyDetector();
		const shots = [0, 300, 900, 1500, 1800, 4000].map((t) => detector.update(pageA, true, t));
		expect(shots).toEqual([false, false, false, true, false, false]);

		const next = [4300, 4600, 5800].map((t) => detector.update(pageB, true, t));
		expect(next).toEqual([false, false, true]);
	});

	it('ページの枠がなければ撮らない', () => {
		const detector = createSteadyDetector();
		expect([0, 300, 5000].map((t) => detector.update(pageA, false, t))).not.toContain(true);
	});

	it('手で撮ったページは自動で撮り直さない', () => {
		const detector = createSteadyDetector();
		detector.update(pageA, true, 0);
		detector.markTaken();
		expect([300, 2000, 5000].map((t) => detector.update(pageA, true, t))).not.toContain(true);
	});
});

describe('isBlurry', () => {
	it('細かい模様はくっきり、なだらかな明暗はぶれとみなす', () => {
		expect(isBlurry(frame((x, y) => ((x + y) % 4 < 2 ? 20 : 230)))).toBe(false);
		expect(isBlurry(frame((x) => 100 + x))).toBe(true);
	});
});
