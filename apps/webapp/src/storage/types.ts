import type {
	ColorMode,
	CorrectionParameters,
	CurveGrid,
	MaskDot,
	PageIssue,
	Quad,
	SplitParameters,
} from '@/imaging/types';

/** 保存データの形式。変えるときは migrate.ts に移行処理を足す */
export const SCHEMA_VERSION = 2;

export interface Folder {
	id: string;
	name: string;
	createdAt: number;
	schemaVersion: number;
}

export interface Project {
	id: string;
	name: string;
	folderId: string | null;
	createdAt: number;
	updatedAt: number;
	/** ページ順はこの配列だけで決まる */
	pageIds: string[];
	/** 「このまま」とした、抜けの疑いがあるページ番号 */
	ignoredGaps: number[];
	/** 削除した日時。元に戻せる間はデータを残す */
	deletedAt: number | null;
	schemaVersion: number;
}

export type CaptureMode = 'document' | 'book' | 'spread';

export type IssueKind = PageIssue['kind'];

interface CropParameters {
	corners: Quad;
	/** 自動検出の結果。「自動検出に戻す」で使う */
	detected: { corners: Quad; splitRatio: number };
}

export interface PageRecord {
	id: string;
	projectId: string;
	sourceName: string;
	captureMode: CaptureMode;
	originalImageId: string;
	processedImageId: string | null;
	thumbnailId: string | null;
	/** 補正画像の大きさ（px） */
	width: number;
	height: number;
	/** null は未解析 */
	cropParameters: CropParameters | null;
	splitParameters: SplitParameters | null;
	correctionParameters: CorrectionParameters;
	/** 曲面補正の格子。一度求めたら使い回し、切り抜く範囲が変わったら求め直す */
	curveGrid: CurveGrid | null;
	repairMask: MaskDot[];
	/** サーバーの AI で修復した画像。ないときは周りの紙の色で埋める */
	repairedImageId: string | null;
	/** 修復結果の確認状況。review は採用前 */
	repairState: 'none' | 'review' | 'accepted' | 'kept';
	issues: PageIssue[];
	/** 利用者が「このまま」とした確認項目 */
	resolvedIssues: IssueKind[];
	ocrResultId: string | null;
	processingStatus: 'pending' | 'done' | 'failed';
	/** 編集のたびに増える。処理中に編集されたことを見分ける */
	revision: number;
	/** 画質を下げてやり直すときの長辺の上限 */
	maxSideOverride: number | null;
	createdAt: number;
	schemaVersion: number;
}

export interface ImageRecord {
	id: string;
	blob: Blob;
}

export type OcrLanguage = 'horizontal' | 'vertical' | 'english' | 'mixed';

/** 補正画像に対する割合で表した 1 行分の文字と位置 */
interface TextLine {
	text: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface OcrResult {
	id: string;
	pageId: string;
	language: OcrLanguage;
	text: string;
	lines: TextLine[];
	/** 0〜100。自分で入力したときは null */
	confidence: number | null;
	modelVersion: string;
	/** 読み取りの後に画像を直したため、確認し直す必要がある */
	stale: boolean;
	updatedAt: number;
	schemaVersion: number;
}

export type OutputQuality = 'light' | 'standard' | 'high';

/** 端末の中とサーバーのどちらで動かすかを選べる処理 */
export type ServerTask = 'curve' | 'repair' | 'ocr';

export interface AppSettings {
	id: 'app';
	/** server でも、利用者がボタンを押した処理だけを送る */
	processingMode: 'local' | 'server';
	server: { url: string; token: string; tasks: ServerTask[] };
	preferredLanguage: 'mixed' | 'japanese' | 'english';
	outputQuality: OutputQuality;
	defaultColorMode: ColorMode;
	schemaVersion: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
	id: 'app',
	processingMode: 'local',
	server: { url: '', token: '', tasks: ['curve', 'repair', 'ocr'] },
	preferredLanguage: 'mixed',
	outputQuality: 'standard',
	defaultColorMode: 'color',
	schemaVersion: SCHEMA_VERSION,
};
