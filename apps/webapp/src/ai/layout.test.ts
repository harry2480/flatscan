import { describe, expect, it } from 'vitest';
import { arrange } from './layout';
import type { OcrOutput, TextBox } from './types';

const word = (text: string, x: number, y: number, width: number, height = 0.02): TextBox => ({
	text,
	x,
	y,
	width,
	height,
});

/** words を渡さないと、1 行が 1 つの塊になる */
const line = (box: TextBox, words = [box]): OcrOutput['lines'][number] => ({ ...box, words });

const page = { vertical: false, aspect: 0.7 };

describe('arrange', () => {
	it('見出しの下の 2 段組みを、左の段から順に読む', () => {
		const rows = [0.2, 0.24, 0.28, 0.32];
		const lines = [
			line(word('見出し', 0.1, 0.1, 0.8)),
			...rows.flatMap((y, i) => [
				line(word(`右${i}`, 0.55, y, 0.35)),
				line(word(`左${i}`, 0.1, y, 0.35)),
			]),
			line(word('結び', 0.1, 0.5, 0.8)),
		];

		expect(arrange(lines, [], page).text.split('\n')).toEqual([
			'見出し',
			...rows.map((_, i) => `左${i}`),
			...rows.map((_, i) => `右${i}`),
			'結び',
		]);
	});

	it('隣の段とつながって読まれた行を、段の間で切る', () => {
		const lines = [0.2, 0.24, 0.28].map((y, i) => {
			const words = [word(`左${i}`, 0.1, y, 0.35), word(`右${i}`, 0.55, y, 0.35)];
			return line(word(`左${i}右${i}`, 0.1, y, 0.8), words);
		});

		expect(arrange(lines, [], page).text).toBe('左0\n左1\n左2\n右0\n右1\n右2');
	});

	it('目次のページ番号は段とみなさず、同じ行に残す', () => {
		const lines = [0.2, 0.24, 0.28].flatMap((y, i) => [
			line(word(`第${i + 1}章`, 0.1, y, 0.3)),
			line(word(`${i * 10}`, 0.85, y, 0.05)),
		]);

		expect(arrange(lines, [], page).text).toBe('第1章 0\n第2章 10\n第3章 20');
	});

	it('縦書きの 2 段を、上の段の右の行から順に読む', () => {
		const columns = [0.8, 0.75, 0.7];
		const lines = columns.flatMap((x, i) => [
			line(word(`下${i}`, x, 0.55, 0.03, 0.35)),
			line(word(`上${i}`, x, 0.1, 0.03, 0.35)),
		]);

		expect(arrange(lines, [], { ...page, vertical: true }).text).toBe(
			'上0\n上1\n上2\n下0\n下1\n下2',
		);
	});

	it('縦書きでも、下の端のページ番号を最後に置く', () => {
		const lines = [
			line(word('12', 0.5, 0.95, 0.03)),
			line(word('一行目', 0.8, 0.1, 0.03, 0.7)),
			line(word('二行目', 0.3, 0.1, 0.03, 0.7)),
		];

		expect(arrange(lines, [], { ...page, vertical: true }).text).toBe('一行目\n二行目\n12');
	});

	it('表をマスごとに分け、1 行をタブで区切る', () => {
		const table = { xs: [0.1, 0.5, 0.9], ys: [0.3, 0.4, 0.5] };
		const lines = [
			line(word('前の文', 0.1, 0.2, 0.8)),
			line(word('品名 値段', 0.12, 0.34, 0.6), [
				word('品名', 0.12, 0.34, 0.1),
				word('値段', 0.6, 0.34, 0.1),
			]),
			line(word('100', 0.6, 0.44, 0.1)),
			line(word('後の文', 0.1, 0.6, 0.8)),
		];

		const result = arrange(lines, [table], page);

		expect(result.text).toBe('前の文\n品名\t値段\n\t100\n後の文');
		expect(result.lines).toHaveLength(4);
	});

	it('紙面の端にある表の数字を、ページ番号と取り違えない', () => {
		const table = { xs: [0.1, 0.5, 0.9], ys: [0.8, 0.88, 0.96] };
		const lines = [
			line(word('りんご', 0.12, 0.83, 0.1)),
			line(word('120', 0.6, 0.83, 0.1)),
			line(word('みかん', 0.12, 0.91, 0.1)),
			line(word('80', 0.6, 0.91, 0.1)),
		];

		expect(arrange(lines, [table], page).text).toBe('りんご\t120\nみかん\t80');
	});

	it('段も表もないページは、読み取った行をそのまま返す', () => {
		const words = [word('quick', 0.1, 0.2, 0.1), word('fox', 0.21, 0.2, 0.1)];
		const box = word('quick fox', 0.1, 0.2, 0.21);

		expect(arrange([line(box, words)], [], page)).toEqual({ text: 'quick fox', lines: [box] });
	});
});
