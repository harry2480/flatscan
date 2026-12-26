import type { Table } from '@/imaging/types';
import { tidyLine } from './ocr-text';
import type { OcrOutput, TextBox } from './types';

/** 文字の進む向きを横にそろえた範囲。縦書きは 90 度回して、横書きと同じ手順で扱う */
interface Span {
	start: number;
	end: number;
	top: number;
	bottom: number;
}

interface Item extends Span {
	/** 表は 1 行ずつ、まとめて動かす */
	lines: TextBox[];
	table: boolean;
}

/** 段の間とみなす空きと、段とみなす幅・行数の下限。検証前の暫定値 */
const COLUMN_GAP = 0.015;
const COLUMN_MIN_WIDTH = 0.2;
const COLUMN_MIN_LINES = 3;
/** 1 行の中で、別の段とみなす空き（行の高さに対する比） */
const WORD_GAP = 1.8;

const toSpan = (box: TextBox, vertical: boolean): Span =>
	vertical
		? {
				start: box.y,
				end: box.y + box.height,
				top: 1 - box.x - box.width,
				bottom: 1 - box.x,
			}
		: { start: box.x, end: box.x + box.width, top: box.y, bottom: box.y + box.height };

function unite(text: string, boxes: TextBox[]): TextBox {
	const x = Math.min(...boxes.map((b) => b.x));
	const y = Math.min(...boxes.map((b) => b.y));
	return {
		text,
		x,
		y,
		width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
		height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
	};
}

function toItem(line: TextBox, vertical: boolean): Item {
	return { ...toSpan(line, vertical), lines: [line], table: false };
}

const joinWords = (words: TextBox[]) => tidyLine(words.map((word) => word.text).join(' '));

/** 行の中の広い空きで区切る。隣の段の文字が 1 行につながって読まれることがある */
function splitLine(words: TextBox[], vertical: boolean, aspect: number): Item[] {
	const groups: TextBox[][] = [];
	let end = -Infinity;
	for (const word of words) {
		const span = toSpan(word, vertical);
		// 割合の 1 は、縦と横で実際の長さが違う
		const height = (span.bottom - span.top) * (vertical ? aspect : 1 / aspect);
		if (groups.length === 0 || span.start - end > height * WORD_GAP) groups.push([word]);
		else groups[groups.length - 1].push(word);
		end = Math.max(end, span.end);
	}
	return groups.map((group) => toItem(unite(joinWords(group), group), vertical));
}

/** 重なりのない位置で上下に分ける */
function toBands(items: Item[]): Item[][] {
	const bands: Item[][] = [];
	let bottom = -Infinity;
	for (const item of items.toSorted((a, b) => a.top - b.top)) {
		// 行の間が詰まった本では、上下の行の範囲が少し重なる
		const overlap = (bottom - item.top) / (item.bottom - item.top);
		if (bands.length === 0 || overlap < 0.35) bands.push([item]);
		else bands[bands.length - 1].push(item);
		bottom = Math.max(bottom, item.bottom);
	}
	return bands;
}

/** 左右の段に分ける。目次のページ番号のような細い列は、段とみなさない */
function splitColumns(items: Item[]): [Item[], Item[]] | null {
	const sorted = items.toSorted((a, b) => a.start - b.start);
	let end = -Infinity;
	for (const [i, item] of sorted.entries()) {
		if (i > 0 && item.start - end >= COLUMN_GAP) {
			const sides: [Item[], Item[]] = [sorted.slice(0, i), sorted.slice(i)];
			const enough = sides.every((side) => {
				const width = Math.max(...side.map((s) => s.end)) - Math.min(...side.map((s) => s.start));
				return width >= COLUMN_MIN_WIDTH && toBands(side).length >= COLUMN_MIN_LINES;
			});
			if (enough) return sides;
		}
		end = Math.max(end, item.end);
	}
	return null;
}

/** 段に分かれていなければ、同じ高さにあるものを 1 行に戻す */
function joinBand(band: Item[]): TextBox[] {
	const rows: Item[][] = [];
	for (const item of band.toSorted((a, b) => a.top + a.bottom - b.top - b.bottom)) {
		const row = rows.at(-1);
		const middle = (item.top + item.bottom) / 2;
		const same = row?.every((r) => !r.table && middle > r.top && middle < r.bottom);
		if (row && same && !item.table) row.push(item);
		else rows.push([item]);
	}
	return rows.flatMap((row) => {
		if (row.length === 1) return row[0].lines;
		const boxes = row.toSorted((a, b) => a.start - b.start).flatMap((item) => item.lines);
		return [unite(joinWords(boxes), boxes)];
	});
}

/** 見出しなどで区切られた範囲ごとに段を探し、読む順に並べる */
function order(items: Item[]): TextBox[] {
	const bands = toBands(items);
	const result: TextBox[] = [];
	for (let from = 0; from < bands.length;) {
		let found: { to: number; columns: [Item[], Item[]] } | null = null;
		for (let to = bands.length; to > from && !found; to--) {
			const columns = splitColumns(bands.slice(from, to).flat());
			if (columns) found = { to, columns };
		}
		if (found) {
			result.push(...order(found.columns[0]), ...order(found.columns[1]));
			from = found.to;
		} else {
			result.push(...joinBand(bands[from]));
			from++;
		}
	}
	return result;
}

const cellOf = (at: number, edges: number[]) => edges.findIndex((edge) => at < edge) - 1;

/** 表の文字をマスに分け、1 行をタブで区切った文字にする */
function readTable(table: Table, words: TextBox[], vertical: boolean): TextBox[] {
	const { xs, ys } = table;
	const cells = ys.slice(1).map(() => xs.slice(1).map((): TextBox[] => []));
	for (const word of words) {
		const row = cellOf(word.y + word.height / 2, ys);
		const col = cellOf(word.x + word.width / 2, xs);
		cells[row]?.[col]?.push(word);
	}
	return cells
		.map((row, i) => ({
			text: row
				.map((cell) =>
					toBands(cell.map((word) => toItem(word, vertical)))
						.flatMap(joinBand)
						.map((line) => line.text)
						.join(' '),
				)
				.join('\t'),
			x: xs[0],
			y: ys[i],
			width: xs[xs.length - 1] - xs[0],
			height: ys[i + 1] - ys[i],
		}))
		.filter((row) => row.text.trim());
}

const isInside = (word: TextBox, { xs, ys }: Table) => {
	const x = word.x + word.width / 2;
	const y = word.y + word.height / 2;
	return x > xs[0] && x < xs[xs.length - 1] && y > ys[0] && y < ys[ys.length - 1];
};

/** 紙面の上下の端にある、数字だけの行 */
const isFolio = (line: TextBox) =>
	/^\d{1,4}$/.test(line.text.trim()) && (line.y < 0.1 || line.y + line.height > 0.9);

/**
 * 読み取った行を、段組みと表の構造に沿って読む順に並べる。
 * aspect は画像の幅 ÷ 高さ。text の行と lines は 1 対 1 で対応する。
 */
export function arrange(
	lines: OcrOutput['lines'],
	tables: Table[],
	{ vertical, aspect }: { vertical: boolean; aspect: number },
): { text: string; lines: TextBox[] } {
	const inTable = tables.map((): TextBox[] => []);
	const items: Item[] = [];
	const folios: TextBox[] = [];
	for (const { words, ...line } of lines) {
		if (isFolio(line) && !tables.some((table) => isInside(line, table))) {
			folios.push(line);
			continue;
		}
		const outside = (words.length > 0 ? words : [line]).filter((word) => {
			const at = tables.findIndex((table) => isInside(word, table));
			if (at >= 0) inTable[at].push(word);
			return at < 0;
		});
		const parts = splitLine(outside, vertical, aspect);
		// 区切る必要がなければ、読み取った結果をそのまま使う
		if (parts.length === 1 && outside.length === words.length) items.push(toItem(line, vertical));
		else items.push(...parts);
	}
	tables.forEach((table, i) => {
		const rows = readTable(table, inTable[i], vertical);
		if (rows.length === 0) return;
		items.push({ ...toSpan(unite('', rows), vertical), lines: rows, table: true });
	});
	const arranged = [
		...folios.filter((line) => line.y < 0.5),
		...order(items),
		...folios.filter((line) => line.y >= 0.5),
	];
	return { text: arranged.map((line) => line.text).join('\n'), lines: arranged };
}
