import type { ImagingFailure } from './errors';
import type { AnalyzeResult, Quad, RenderRequest, RenderResult, Table } from './types';

export type WorkerRequest = { id: number } & (
	| { method: 'analyze'; original: Blob; spread: boolean }
	| { method: 'render'; original: Blob; request: RenderRequest }
	| { method: 'detectFrame'; frame: ImageData }
	| { method: 'findTables'; image: Blob }
);

export type WorkerResponse = { id: number } & (
	| { ok: true; result: AnalyzeResult | RenderResult | Quad | Table[] | null }
	| { ok: false; reason: ImagingFailure }
);
