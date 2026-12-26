import {
	type PDFDocument,
	PDFHexString,
	PDFName,
	PDFOperator,
	PDFOperatorNames,
	type PDFPage,
	type PDFRef,
} from 'pdf-lib';
import type { TextPosition } from './types';

/**
 * 透明な文字だけに使う、字形を持たないフォント。
 * 文字コードを UTF-16 のまま使い、ToUnicode で同じ値へ対応づけるため、
 * 日本語フォントを埋め込まずに検索とコピーができる。
 */
export function embedInvisibleFont(doc: PDFDocument): PDFRef {
	const { context } = doc;
	const descriptor = context.register(
		context.obj({
			Type: 'FontDescriptor',
			FontName: 'FlatScanInvisible',
			Flags: 4,
			FontBBox: [0, -200, 1000, 800],
			ItalicAngle: 0,
			Ascent: 800,
			Descent: -200,
			CapHeight: 800,
			StemV: 80,
		}),
	);
	const cidFont = context.register(
		context.obj({
			Type: 'Font',
			Subtype: 'CIDFontType2',
			BaseFont: 'FlatScanInvisible',
			CIDSystemInfo: {
				Registry: PDFHexString.of('41646f6265'),
				Ordering: PDFHexString.of('4964656e74697479'),
				Supplement: 0,
			},
			FontDescriptor: descriptor,
			DW: 1000,
			CIDToGIDMap: 'Identity',
		}),
	);
	const toUnicode = context.register(
		context.flateStream(
			[
				'/CIDInit /ProcSet findresource begin',
				'12 dict begin',
				'begincmap',
				'/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
				'/CMapName /Adobe-Identity-UCS def',
				'/CMapType 2 def',
				'1 begincodespacerange',
				'<0000> <FFFF>',
				'endcodespacerange',
				// 範囲は上位バイトをまたげないため、256 個に分ける。1 つのまとまりは 100 行まで
				...[0, 100, 200].flatMap((start) => {
					const count = Math.min(100, 256 - start);
					return [
						`${count} beginbfrange`,
						...Array.from({ length: count }, (_, i) => {
							const high = (start + i).toString(16).padStart(2, '0');
							return `<${high}00> <${high}ff> <${high}00>`;
						}),
						'endbfrange',
					];
				}),
				'endcmap',
				'CMapName currentdict /CMap defineresource pop',
				'end',
				'end',
			].join('\n'),
		),
	);
	return context.register(
		context.obj({
			Type: 'Font',
			Subtype: 'Type0',
			BaseFont: 'FlatScanInvisible',
			Encoding: 'Identity-H',
			DescendantFonts: [cidFont],
			ToUnicode: toUnicode,
		}),
	);
}

const toHex = (text: string) =>
	PDFHexString.of(
		Array.from({ length: text.length }, (_, i) =>
			text.charCodeAt(i).toString(16).padStart(4, '0'),
		).join(''),
	);

/** 利用者が直した文字を、読み取ったときの行の位置に割り当てる */
export function placeEditedText(text: string, lines: TextPosition[]): TextPosition[] {
	const edited = text
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
	if (edited.length === 0) return [];
	if (edited.length === lines.length) return lines.map((line, i) => ({ ...line, text: edited[i] }));

	// 行の数が変わったら対応がわからないため、文字のある範囲に均等に並べる
	const left = Math.min(0.9, ...lines.map((l) => l.x), lines.length ? 1 : 0.1);
	const top = Math.min(0.9, ...lines.map((l) => l.y), lines.length ? 1 : 0.1);
	const right = Math.max(left + 0.1, ...lines.map((l) => l.x + l.width), lines.length ? 0 : 0.9);
	const bottom = Math.max(top + 0.1, ...lines.map((l) => l.y + l.height), lines.length ? 0 : 0.9);
	const height = (bottom - top) / edited.length;
	return edited.map((line, i) => ({
		text: line,
		x: left,
		y: top + height * i,
		width: right - left,
		height: height * 0.8,
	}));
}

/** 画像の上に、見えない文字を重ねる。area は画像を置いた範囲（pt） */
export function drawInvisibleText(
	page: PDFPage,
	font: PDFRef,
	lines: TextPosition[],
	area: { x: number; y: number; width: number; height: number },
): void {
	if (lines.length === 0) return;
	const name = PDFName.of('FlatScanText');
	page.node.setFontDictionary(name, font);
	const op = PDFOperator.of;
	const number = (n: number) => page.doc.context.obj(Number(n.toFixed(3)));
	const operators = [
		op(PDFOperatorNames.BeginText),
		op(PDFOperatorNames.SetTextRenderingMode, [number(3)]),
	];
	for (const line of lines) {
		const x = area.x + line.x * area.width;
		const top = area.y + (1 - line.y) * area.height;
		const width = line.width * area.width;
		const height = line.height * area.height;
		const vertical = height > width * 1.5 && line.text.length > 1;
		const size = Math.max(1, vertical ? width : height);
		const length = vertical ? height : width;
		// 字の幅はすべて 1em なので、行の長さに合わせて伸縮する
		const scale = Math.max(1, (length / (line.text.length * size)) * 100);
		const matrix = vertical
			? [0, -1, 1, 0, x + size * 0.2, top]
			: [1, 0, 0, 1, x, top - height + size * 0.2];
		operators.push(
			op(PDFOperatorNames.SetFontAndSize, [name, number(size)]),
			op(PDFOperatorNames.SetTextHorizontalScaling, [number(scale)]),
			op(PDFOperatorNames.SetTextMatrix, matrix.map(number)),
			op(PDFOperatorNames.ShowText, [toHex(line.text)]),
		);
	}
	operators.push(op(PDFOperatorNames.EndText));
	page.pushOperators(...operators);
}
