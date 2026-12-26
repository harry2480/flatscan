// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { exportPages, placeOnPaper } from './exporter';
import { safeFileName } from './file-name';
import { placeEditedText } from './text-layer';
import type { ExportOptions, ExportPage } from './types';

// 1×1 の JPEG
const JPEG = Buffer.from(
	'/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z',
	'base64',
);

const page = (text: string, lines: ExportPage['lines'] = []): ExportPage => ({
	image: async () => new Blob([JPEG]),
	text,
	lines,
});

const options = (changes: Partial<ExportOptions> = {}): ExportOptions => ({
	format: 'pdf',
	fileName: '住宅性能の基礎',
	quality: 80,
	paper: 'a4',
	zip: true,
	signal: new AbortController().signal,
	onProgress: () => {},
	...changes,
});

const asIs = async (image: Blob) => image;

describe('exportPages', () => {
	it('ページ数と用紙の大きさが合った PDF を作り、進み具合を知らせる', async () => {
		const onProgress = vi.fn();

		const [file] = await exportPages([page(''), page('')], options({ onProgress }), asIs);

		const doc = await PDFDocument.load(await file.blob.arrayBuffer());
		expect(file.name).toBe('住宅性能の基礎.pdf');
		expect(doc.getPageCount()).toBe(2);
		expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28);
		expect(onProgress.mock.calls).toEqual([[1], [2]]);
	});

	it('画像は連番の名前で 1 つの ZIP にまとめる', async () => {
		const [file] = await exportPages([page(''), page('')], options({ format: 'png' }), asIs);

		const zip = await JSZip.loadAsync(await file.blob.arrayBuffer());
		expect(Object.keys(zip.files)).toEqual(['住宅性能の基礎_001.png', '住宅性能の基礎_002.png']);
	});

	it('文字は本のページ順にまとめる', async () => {
		const [file] = await exportPages([page('一'), page('二')], options({ format: 'txt' }), asIs);

		// text() は先頭の BOM を取り除く
		expect(await file.blob.text()).toBe('一\n\n二');
		expect((await file.blob.slice(0, 3).arrayBuffer()).byteLength).toBe(3);
	});

	it('中止すると途中で止まる', async () => {
		const controller = new AbortController();
		const onProgress = () => controller.abort();

		await expect(
			exportPages([page(''), page('')], options({ signal: controller.signal, onProgress }), asIs),
		).rejects.toThrow();
	});

	const hasPdftotext = (() => {
		try {
			execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
			return true;
		} catch {
			return false;
		}
	})();

	it.runIf(hasPdftotext)('検索できる PDF から、横書きと縦書きの日本語を取り出せる', async () => {
		const lines = [
			{ text: '窓の性能 Low-E', x: 0.1, y: 0.1, width: 0.6, height: 0.03 },
			{ text: '縦書きの本文', x: 0.8, y: 0.3, width: 0.04, height: 0.5 },
		];
		const [file] = await exportPages(
			[page('窓の性能 Low-E\n縦書きの本文', lines)],
			options({ format: 'searchable-pdf' }),
			asIs,
		);
		const path = join(mkdtempSync(join(tmpdir(), 'flatscan-')), 'out.pdf');
		writeFileSync(path, Buffer.from(await file.blob.arrayBuffer()));

		const text = execFileSync('pdftotext', ['-raw', path, '-']).toString();

		expect(text).toContain('窓の性能 Low-E');
		expect(text.replace(/\s/g, '')).toContain('縦書きの本文');
	});
});

describe('placeOnPaper', () => {
	it('横長の画像は用紙を横向きにし、比率を保って中央に置く', () => {
		const { size, area } = placeOnPaper(2000, 1000, 'a4');

		expect(size[0]).toBeGreaterThan(size[1]);
		expect(area.width / area.height).toBeCloseTo(2);
		expect(area.y).toBeGreaterThan(0);
	});
});

describe('placeEditedText', () => {
	const lines = [
		{ text: 'あ', x: 0.1, y: 0.1, width: 0.5, height: 0.05 },
		{ text: 'い', x: 0.1, y: 0.2, width: 0.5, height: 0.05 },
	];

	it('行の数が同じなら、直した文字を元の位置に置く', () => {
		expect(placeEditedText('ア\n\nイ', lines)).toEqual([
			{ ...lines[0], text: 'ア' },
			{ ...lines[1], text: 'イ' },
		]);
	});

	it('行の数が変わっても、文字を落とさない', () => {
		const placed = placeEditedText('一\n二\n三', lines);

		expect(placed.map((l) => l.text)).toEqual(['一', '二', '三']);
		expect(placed[0].x).toBeCloseTo(0.1);
		expect(placeEditedText('手で入力', [])[0].width).toBeGreaterThan(0.5);
	});
});

describe('safeFileName', () => {
	it('使えない文字を置き換え、空なら既定の名前にする', () => {
		expect(safeFileName('設計/図面: A?')).toBe('設計_図面_ A_');
		expect(safeFileName(' . ')).toBe('スキャン');
	});
});
