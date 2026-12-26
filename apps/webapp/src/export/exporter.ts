import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { safeFileName } from './file-name';
import { drawInvisibleText, embedInvisibleFont, placeEditedText } from './text-layer';
import type { ExportFile, ExportOptions, ExportPage, PaperSize } from './types';

/** pt（1/72 インチ） */
const PAPER: Record<Exclude<PaperSize, 'image'>, [number, number]> = {
	a4: [595.28, 841.89],
	b5: [515.91, 728.5],
};
/** 「画像と同じ」のときの解像度 */
const IMAGE_DPI = 200;

/** Canvas で形式と画質を変える */
async function convert(image: Blob, type: 'image/jpeg' | 'image/png', quality: number) {
	const bitmap = await createImageBitmap(image);
	const canvas = document.createElement('canvas');
	canvas.width = bitmap.width;
	canvas.height = bitmap.height;
	const context = canvas.getContext('2d');
	if (!context) throw new Error('画像を変換できません');
	context.drawImage(bitmap, 0, 0);
	bitmap.close();
	const blob = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, type, quality / 100),
	);
	canvas.width = 0;
	if (!blob) throw new Error('画像を変換できません');
	return blob;
}

export type ConvertImage = typeof convert;

/** 用紙に収まるように、縦横比を保って中央に置く */
export function placeOnPaper(width: number, height: number, paper: PaperSize) {
	if (paper === 'image') {
		const w = (width / IMAGE_DPI) * 72;
		const h = (height / IMAGE_DPI) * 72;
		return { size: [w, h] as [number, number], area: { x: 0, y: 0, width: w, height: h } };
	}
	const [short, long] = PAPER[paper];
	const size: [number, number] = width > height ? [long, short] : [short, long];
	const scale = Math.min(size[0] / width, size[1] / height);
	const area = {
		x: (size[0] - width * scale) / 2,
		y: (size[1] - height * scale) / 2,
		width: width * scale,
		height: height * scale,
	};
	return { size, area };
}

async function createPdf(
	pages: ExportPage[],
	options: ExportOptions,
	convertImage: ConvertImage,
): Promise<Blob> {
	const doc = await PDFDocument.create();
	doc.setTitle(options.fileName);
	const font = options.format === 'searchable-pdf' ? embedInvisibleFont(doc) : null;
	for (const [index, source] of pages.entries()) {
		options.signal.throwIfAborted();
		const jpeg = await convertImage(await source.image(), 'image/jpeg', options.quality);
		const image = await doc.embedJpg(await jpeg.arrayBuffer());
		const { size, area } = placeOnPaper(image.width, image.height, options.paper);
		const page = doc.addPage(size);
		page.drawImage(image, area);
		if (font) drawInvisibleText(page, font, placeEditedText(source.text, source.lines), area);
		options.onProgress(index + 1);
	}
	const bytes = await doc.save();
	return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

export async function exportPages(
	pages: ExportPage[],
	options: ExportOptions,
	convertImage: ConvertImage = convert,
): Promise<ExportFile[]> {
	const name = safeFileName(options.fileName);
	if (options.format === 'txt') {
		const text = pages.map((page) => page.text).join('\n\n');
		options.onProgress(pages.length);
		// Windows のメモ帳などで文字化けしないように BOM を付ける
		return [{ name: `${name}.txt`, blob: new Blob(['\ufeff', text], { type: 'text/plain' }) }];
	}
	if (options.format === 'pdf' || options.format === 'searchable-pdf') {
		return [{ name: `${name}.pdf`, blob: await createPdf(pages, options, convertImage) }];
	}

	const [type, extension] =
		options.format === 'jpeg' ? (['image/jpeg', 'jpg'] as const) : (['image/png', 'png'] as const);
	const digits = Math.max(3, String(pages.length).length);
	const files: ExportFile[] = [];
	for (const [index, page] of pages.entries()) {
		options.signal.throwIfAborted();
		files.push({
			name: `${name}_${String(index + 1).padStart(digits, '0')}.${extension}`,
			blob: await convertImage(await page.image(), type, options.quality),
		});
		options.onProgress(index + 1);
	}
	if (!options.zip || files.length === 1) return files;
	const zip = new JSZip();
	for (const file of files) zip.file(file.name, await file.blob.arrayBuffer());
	// 画像は圧縮済みなので、まとめるだけにする
	const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
	return [{ name: `${name}.zip`, blob }];
}
