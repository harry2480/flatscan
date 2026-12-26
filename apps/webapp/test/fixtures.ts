import type { AnalyzeResult, RenderResult } from '@/imaging/types';
import { DEFAULT_CORRECTION, FULL_QUAD } from '@/imaging/types';
import type { PageRecord } from '@/storage/types';

export const analysis = (changes: Partial<AnalyzeResult> = {}): AnalyzeResult => ({
	corners: FULL_QUAD,
	splitRatio: 0.5,
	issues: [],
	...changes,
});

export const render = (changes: Partial<RenderResult> = {}): RenderResult => ({
	image: new Blob(['processed']),
	thumbnail: new Blob(['thumb']),
	width: 100,
	height: 140,
	finger: null,
	grid: null,
	curveFailure: null,
	...changes,
});

export const pageRecord = (changes: Partial<PageRecord> = {}): PageRecord => ({
	id: 'page',
	projectId: 'book',
	sourceName: 'IMG_0001.jpg',
	captureMode: 'document',
	originalImageId: 'original',
	processedImageId: 'processed',
	thumbnailId: 'thumbnail',
	width: 100,
	height: 140,
	cropParameters: { corners: FULL_QUAD, detected: { corners: FULL_QUAD, splitRatio: 0.5 } },
	splitParameters: null,
	correctionParameters: DEFAULT_CORRECTION,
	curveGrid: null,
	repairMask: [],
	repairedImageId: null,
	repairState: 'none',
	issues: [],
	resolvedIssues: [],
	ocrResultId: null,
	processingStatus: 'done',
	revision: 0,
	maxSideOverride: null,
	createdAt: 0,
	schemaVersion: 2,
	...changes,
});
