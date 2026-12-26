import { describe, expect, it, vi } from 'vitest';
import { exposeOutput, lazy, patient } from './onnx';

describe('exposeOutput', () => {
	it('元のモデルを変えずに、出力の指定を末尾に加える', () => {
		const joined = exposeOutput(new Uint8Array([1, 2]), 'Add.83');

		const hex = Array.from(joined, (b) => b.toString(16).padStart(2, '0')).join('');
		expect(hex).toBe('01023a10620e0a064164642e383312040a020801');
	});
});

describe('lazy', () => {
	it('成功した結果を使い回し、失敗したら次にやり直す', async () => {
		const load = vi.fn().mockRejectedValueOnce(new Error('失敗')).mockResolvedValue('model');
		const get = lazy(load);

		await expect(get()).rejects.toThrow('失敗');
		await expect(get()).resolves.toBe('model');
		await expect(get()).resolves.toBe('model');
		expect(load).toHaveBeenCalledTimes(2);
	});
});

describe('patient', () => {
	it('上限を過ぎたら待つのをやめ、取得が終わった後は使える', async () => {
		vi.useFakeTimers();
		try {
			let finish: (model: string) => void = () => {};
			const load = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
			const get = patient(load, 1000);
			const first = expect(get()).rejects.toThrow('時間内');
			await vi.advanceTimersByTimeAsync(1000);
			await first;
			await expect(get()).rejects.toThrow('時間内');

			finish('model');
			await vi.advanceTimersByTimeAsync(0);

			await expect(get()).resolves.toBe('model');
			expect(load).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});
});
