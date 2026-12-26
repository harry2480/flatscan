import type { ImagingFailure } from './errors';
import type { AnalyzeResult, Quad, RenderRequest, RenderResult } from './types';

export type WorkerRequest = { id: number } & (
	| { method: 'analyze'; original: Blob; spread: boolean }
	| { method: 'render'; original: Blob; request: RenderRequest }
	| { method: 'detectFrame'; frame: ImageData }
);

export type WorkerResponse = { id: number } & (
	| { ok: true; result: AnalyzeResult | RenderResult | Quad | null }
	| { ok: false; reason: ImagingFailure }
);
