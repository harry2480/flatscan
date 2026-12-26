import { create, type StoreApi, type UseBoundStore } from 'zustand';

export interface QueueItem {
	pageId: string;
	status: 'waiting' | 'running' | 'done' | 'failed';
	/** 失敗した理由 */
	reason?: string;
}

export interface QueueState {
	items: QueueItem[];
	stopped: boolean;
	/** 順番待ちに加える。同じページが待っていれば重ねない。urgent は先に処理する */
	add: (pageIds: string[], options?: { urgent?: boolean }) => void;
	/** 処理中の結果は捨て、終わった分は残す */
	stop: () => void;
	resume: () => void;
}

export type ProcessItem = (pageId: string, signal: AbortSignal) => Promise<void>;

/** 1 ページずつ処理する順番待ち。1 ページが失敗しても残りを続ける */
export function createQueue(
	process: ProcessItem,
	describeError: (error: unknown) => string,
): UseBoundStore<StoreApi<QueueState>> {
	let controller: AbortController | null = null;

	return create<QueueState>((set, get) => {
		const update = (pageId: string, change: Partial<QueueItem>) =>
			set(({ items }) => ({
				items: items.map((item) =>
					item.pageId === pageId && item.status === 'running' ? { ...item, ...change } : item,
				),
			}));

		async function run(): Promise<void> {
			if (controller) return;
			for (;;) {
				const next = get().stopped
					? undefined
					: get().items.find((item) => item.status === 'waiting');
				if (!next) return;
				const { pageId } = next;
				controller = new AbortController();
				const { signal } = controller;
				set(({ items }) => ({
					items: items.map((item) => (item === next ? { ...item, status: 'running' } : item)),
				}));
				try {
					await process(pageId, signal);
					update(pageId, { status: 'done' });
				} catch (error) {
					update(
						pageId,
						signal.aborted
							? { status: 'waiting' }
							: { status: 'failed', reason: describeError(error) },
					);
				}
				controller = null;
			}
		}

		return {
			items: [],
			stopped: false,
			add(pageIds, { urgent = false } = {}) {
				set(({ items, stopped }) => {
					// すべて終わった後に加えたら、新しいまとまりとして数え直す
					const active = items.some((i) => i.status === 'waiting' || i.status === 'running');
					const base = (active ? items : items.filter((i) => i.status === 'failed')).filter(
						(i) => i.status === 'running' || !pageIds.includes(i.pageId),
					);
					const added = pageIds.map((pageId): QueueItem => ({ pageId, status: 'waiting' }));
					const at = urgent ? base.findIndex((i) => i.status === 'waiting') : -1;
					return {
						items: at < 0 ? [...base, ...added] : base.toSpliced(at, 0, ...added),
						stopped: active && stopped,
					};
				});
				void run();
			},
			stop() {
				set({ stopped: true });
				controller?.abort();
			},
			resume() {
				set({ stopped: false });
				void run();
			},
		};
	});
}

export function queueProgress(items: QueueItem[]) {
	const finished = items.filter((i) => i.status === 'done' || i.status === 'failed').length;
	return {
		finished,
		total: items.length,
		active: finished < items.length,
		failed: items.filter((i) => i.status === 'failed'),
	};
}
