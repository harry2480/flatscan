import type { PageIssue } from '@/imaging/types';
import type { OcrResult, PageRecord } from './types';

/** まだ利用者が確認していない項目 */
export function openIssues(page: PageRecord): PageIssue[] {
	return page.issues.filter((issue) => {
		if (issue.kind === 'finger')
			return page.repairState === 'none' || page.repairState === 'review';
		return !page.resolvedIssues.includes(issue.kind);
	});
}

export const needsCheck = (page: PageRecord): boolean => openIssues(page).length > 0;

const SIDE_NAMES = { left: '左', right: '右', top: '上', bottom: '下' };

export function issueLabel(issue: PageIssue): string {
	switch (issue.kind) {
		case 'finger':
			return '指が写っています';
		case 'cut':
			return 'ページの端が切れています';
		case 'frame':
			return '枠が見つかりません';
		case 'split':
			return '左右の境目が不明です';
		case 'curve':
			return 'ゆがみを直せませんでした';
		case 'failed':
			return '処理できませんでした';
	}
}

export function cutMessage(issue: Extract<PageIssue, { kind: 'cut' }>): string {
	const names = issue.sides.map((side) => SIDE_NAMES[side]).join('と');
	return `${names}の端が写っていません`;
}

/** 紙面の一番上か一番下にある、数字だけの行をページ番号とみなす */
export function printedNumber(result: OcrResult | undefined): number | null {
	const lines = (result?.text ?? '')
		.split('\n')
		.map((line) => line.normalize('NFKC').replace(/[\s\-–—・|]/g, ''))
		.filter(Boolean);
	for (const line of [lines.at(-1), lines[0]]) {
		if (line && /^\d{1,4}$/.test(line)) return Number(line);
	}
	return null;
}

export interface Gap {
	/** 抜けの直前にあるページの、本の中での位置 */
	index: number;
	before: number;
	after: number;
	missing: number;
}

/** 紙面のページ番号が 1 つか 2 つ飛んでいる場所を探す。大きな飛びは読み違いとみなす */
export function findGap(numbers: (number | null)[], ignored: number[]): Gap | null {
	for (let i = 0; i + 1 < numbers.length; i++) {
		const before = numbers[i];
		const after = numbers[i + 1];
		if (before === null || after === null) continue;
		const missing = before + 1;
		if (after > missing && after - before <= 3 && !ignored.includes(missing)) {
			return { index: i, before, after, missing };
		}
	}
	return null;
}
