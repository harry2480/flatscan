import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/storage/db';
import { findGap, printedNumber } from '@/storage/review';
import type { Book } from './hooks';

/** 読み取った紙面のページ番号と、抜けの疑い */
export function usePrintedNumbers(book: Book) {
	const ids = book.pages.map((p) => p.ocrResultId ?? '');
	const numbers =
		useLiveQuery(
			async () => (await db.ocrResults.bulkGet(ids)).map((result) => printedNumber(result)),
			[ids.join()],
		) ?? [];
	return { numbers, gap: findGap(numbers, book.project.ignoredGaps) };
}
