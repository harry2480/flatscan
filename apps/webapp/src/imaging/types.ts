/** 画像に対する割合（0〜1）で表した位置 */
export interface Point {
	x: number;
	y: number;
}

/** 左上・右上・右下・左下の順 */
export type Quad = [Point, Point, Point, Point];

export type Side = 'left' | 'right' | 'top' | 'bottom';

export interface SplitParameters {
	side: 'left' | 'right';
	/** 左端から見た分割位置の割合 */
	ratio: number;
}

export type ColorMode = 'color' | 'gray' | 'bw';

export interface CorrectionParameters {
	/** 時計回りの角度 */
	rotation: 0 | 90 | 180 | 270;
	/** 上下の反りの手動補正。0〜100 で、50 が補正なし */
	curve: number;
	colorMode: ColorMode;
	/** 以下 3 つは 0〜100。明るさとコントラストは 50 が変化なし */
	brightness: number;
	contrast: number;
	sharpness: number;
	removeShadow: boolean;
	denoise: boolean;
	reduceBleed: boolean;
}

/** 指を消す範囲の円。回転前の補正画像に対する割合で、r は幅に対する割合 */
export interface MaskDot {
	x: number;
	y: number;
	r: number;
}

/** 利用者の確認が必要な点 */
export type PageIssue =
	| { kind: 'finger'; dots: MaskDot[]; overText: boolean }
	| { kind: 'cut'; sides: Side[] }
	| { kind: 'frame' }
	| { kind: 'split' }
	| { kind: 'failed'; reason: 'memory' | 'broken' | 'unknown' };

export interface AnalyzeResult {
	corners: Quad;
	splitRatio: number;
	issues: PageIssue[];
}

export interface RenderRequest {
	corners: Quad;
	split: SplitParameters | null;
	correction: CorrectionParameters;
	mask: MaskDot[];
	/** 出力画像の長辺の上限（px） */
	maxSide: number;
	/** JPEG の画質（0〜1） */
	quality: number;
	detectFingers: boolean;
}

export interface RenderResult {
	image: Blob;
	thumbnail: Blob;
	width: number;
	height: number;
	finger: { dots: MaskDot[]; overText: boolean } | null;
}

/** 罫線で囲まれた表。xs と ys は罫線の位置で、画像に対する割合 */
export interface Table {
	xs: number[];
	ys: number[];
}

/**
 * 画像処理の共通インターフェース。
 * 実装を差し替えても、保存や画面には影響しない。
 */
export interface ImagingEngine {
	analyze(original: Blob, options: { spread: boolean }): Promise<AnalyzeResult>;
	render(original: Blob, request: RenderRequest): Promise<RenderResult>;
	/** 撮影中の映像からページの枠を探す */
	detectFrame(frame: ImageData): Promise<Quad | null>;
	/** 補正後の画像から、罫線で囲まれた表を探す */
	findTables(image: Blob): Promise<Table[]>;
}

export const DEFAULT_CORRECTION: CorrectionParameters = {
	rotation: 0,
	curve: 50,
	colorMode: 'color',
	brightness: 50,
	contrast: 50,
	sharpness: 30,
	removeShadow: true,
	denoise: false,
	reduceBleed: false,
};

export const FULL_QUAD: Quad = [
	{ x: 0, y: 0 },
	{ x: 1, y: 0 },
	{ x: 1, y: 1 },
	{ x: 0, y: 1 },
];
