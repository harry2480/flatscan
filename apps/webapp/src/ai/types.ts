export type OcrMode = 'horizontal' | 'vertical' | 'english' | 'mixed';

/** 位置は画像に対する割合 */
export interface TextBox {
	text: string;
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface OcrOutput {
	/** words は、1 行を空白などで区切ったもの。段組みや表のマスに分けるために使う */
	lines: (TextBox & { words: TextBox[] })[];
	/** 0〜100 */
	confidence: number;
	modelVersion: string;
}

/** OCR の共通インターフェース。端末内とサーバーのどちらも同じ形で実装する */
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
