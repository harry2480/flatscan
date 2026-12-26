import { describe, expect, it, vi } from 'vitest';
import { createQueue, queueProgress } from './queue';

const statuses = (queue: ReturnType<typeof createQueue>) =>
	queue.getState().items.map((item) => `${item.pageId}:${item.status}`);

describe('createQueue', () => {
	it('1 ページが失敗しても残りを続け、理由を残す', async () => {
		const queue = createQueue(
			async (id) => {
				if (id === 'b') throw new Error('memory');
			},
			() => 'メモリ不足',
		);

		queue.getState().add(['a', 'b', 'c']);

		await vi.waitFor(() => expect(statuses(queue)).toEqual(['a:done', 'b:failed', 'c:done']));
		expect(queueProgress(queue.getState().items).failed).toEqual([
			{ pageId: 'b', status: 'failed', reason: 'メモリ不足' },
		]);
	});

	it('中止すると処理中のページを待機に戻し、続きから再開できる', async () => {
		let release = () => {};
		const queue = createQueue(
			(id, signal) =>
				id === 'a'
					? Promise.resolve()
					: new Promise((resolve, reject) => {
							release = resolve;
							signal.addEventListener('abort', () => reject(signal.reason));
						}),
			String,
		);
		queue.getState().add(['a', 'b']);
		await vi.waitFor(() => expect(statuses(queue)).toEqual(['a:done', 'b:running']));

		queue.getState().stop();
		await vi.waitFor(() => expect(statuses(queue)).toEqual(['a:done', 'b:waiting']));

		queue.getState().resume();
		await vi.waitFor(() => expect(statuses(queue)).toEqual(['a:done', 'b:running']));
		release();
		await vi.waitFor(() => expect(statuses(queue)).toEqual(['a:done', 'b:done']));
	});

	it('処理中のページをもう一度加えると、終わった後にやり直す', async () => {
		const process = vi.fn(async () => {});
		const queue = createQueue(process, String);

		queue.getState().add(['a']);
		queue.getState().add(['a']);

		await vi.waitFor(() => expect(process).toHaveBeenCalledTimes(2));
	});
});
