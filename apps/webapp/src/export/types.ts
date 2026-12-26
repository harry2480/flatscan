export type ExportFormat = 'pdf' | 'searchable-pdf' | 'jpeg' | 'png' | 'txt';
export type PaperSize = 'a4' | 'b5' | 'image';

export interface TextPosition {
	text: string;
	/** 画像に対する割合 */
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface ExportPage {
	image: () => Promise<Blob>;
	text: string;
	lines: TextPosition[];
}

export interface ExportOptions {
	format: ExportFormat;
	fileName: string;
	/** 0〜100 */
	quality: number;
	paper: PaperSize;
	zip: boolean;
	signal: AbortSignal;
	onProgress: (done: number) => void;
}

export interface ExportFile {
	name: string;
	blob: Blob;
}
