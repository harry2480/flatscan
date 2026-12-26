import { describe, expect, it } from 'vitest';
import { pageRecord } from '../../test/fixtures';
import { findGap, needsCheck, printedNumber } from './review';
import type { OcrResult } from './types';

const finger = { kind: 'finger' as const, dots: [], overText: true };

describe('needsCheck', () => {
	it('指の修復は、結果を採用するかそのままにするまで確認が必要', () => {
		expect(needsCheck(pageRecord({ issues: [finger] }))).toBe(true);
		expect(needsCheck(pageRecord({ issues: [finger], repairState: 'review' }))).toBe(true);
		expect(needsCheck(pageRecord({ issues: [finger], repairState: 'accepted' }))).toBe(false);
		expect(needsCheck(pageRecord({ issues: [finger], repairState: 'kept' }))).toBe(false);
	});

	it('「このまま」とした項目は数えない', () => {
		const issues = [{ kind: 'cut' as const, sides: ['left' as const] }];

		expect(needsCheck(pageRecord({ issues }))).toBe(true);
		expect(needsCheck(pageRecord({ issues, resolvedIssues: ['cut'] }))).toBe(false);
	});
});

describe('printedNumber', () => {
	it.each([
		['本文です。\n26', 26],
		['－ ２６ －\n本文です。', 26],
		['2024年の記録\n本文です。', null],
		['', null],
	])('%j から %s を読む', (text, expected) => {
		expect(printedNumber({ text } as OcrResult)).toBe(expected);
	});
});

describe('findGap', () => {
	it('番号が飛んでいる場所を返す', () => {
		expect(findGap([24, 25, 26, 28], [])).toEqual({ index: 2, before: 26, after: 28, missing: 27 });
	});

	it('読めないページ、大きな飛び、無視した番号では知らせない', () => {
		expect(findGap([24, null, 26, 90, 5], [])).toBeNull();
		expect(findGap([26, 28], [27])).toBeNull();
	});
});
