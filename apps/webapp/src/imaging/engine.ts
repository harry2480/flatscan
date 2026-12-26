import { ImagingError } from './errors';
import type { WorkerRequest, WorkerResponse } from './protocol';
import type { AnalyzeResult, ImagingEngine, Quad, RenderResult, Table } from './types';

type RequestBody = WorkerRequest extends infer R
	? R extends unknown
		? Omit<R, 'id'>
		: never
	: never;

/** ブラウザ内の Web Worker で動く実装。画像を外部へ送信しない */
function createLocalEngine(): ImagingEngine {
	let worker: Worker | null = null;
	let nextId = 0;
	const waiting = new Map<
		number,
		{ resolve: (value: never) => void; reject: (error: ImagingError) => void }
	>();

	function start(): Worker {
		const created = new Worker(new URL('./imaging.worker.ts', import.meta.url), { type: 'module' });
		created.onmessage = (event: MessageEvent<WorkerResponse>) => {
			const response = event.data;
			const pending = waiting.get(response.id);
			waiting.delete(response.id);
			if (response.ok) pending?.resolve(response.result as never);
			else pending?.reject(new ImagingError(response.reason));
		};
		// メモリ不足などで Worker ごと落ちたときは、次の処理で作り直す
		created.onerror = () => {
			created.terminate();
			worker = null;
			for (const { reject } of waiting.values()) reject(new ImagingError('memory'));
			waiting.clear();
		};
		return created;
	}

	function call<T>(body: RequestBody): Promise<T> {
		worker ??= start();
		const id = nextId++;
		return new Promise<T>((resolve, reject) => {
			waiting.set(id, { resolve, reject });
			worker?.postMessage({ ...body, id });
		});
	}

	return {
		analyze: (original, { spread }) => call<AnalyzeResult>({ method: 'analyze', original, spread }),
		render: (original, request) => call<RenderResult>({ method: 'render', original, request }),
		detectFrame: (frame) => call<Quad | null>({ method: 'detectFrame', frame }),
		findTables: (image) => call<Table[]>({ method: 'findTables', image }),
	};
}

let engine: ImagingEngine | null = null;

export function getImagingEngine(): ImagingEngine {
	engine ??= createLocalEngine();
	return engine;
}
