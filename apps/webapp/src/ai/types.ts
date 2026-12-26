export type OcrMode = 'horizontal' | 'vertical' | 'english' | 'mixed';

export interface OcrOutput {
	text: string;
	/** 位置は画像に対する割合 */
	lines: { text: string; x: number; y: number; width: number; height: number }[];
	/** 0〜100 */
	confidence: number;
	modelVersion: string;
}

/** OCR の共通インターフェース。サーバー版を足すときも同じ形で実装する */
export interface OcrEngine {
	recognize(image: Blob, mode: OcrMode, signal: AbortSignal): Promise<OcrOutput>;
}

export class OcrError extends Error {
	/** assets は読み取り用ファイルを取得できなかったとき */
	constructor(readonly reason: 'assets' | 'failed') {
		super(`文字を読み取れませんでした（${reason}）`);
		this.name = 'OcrError';
	}
}
