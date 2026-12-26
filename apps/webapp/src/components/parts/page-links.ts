import { hrefTo } from '@/lib/router';
import { openIssues } from '@/storage/review';
import type { PageRecord } from '@/storage/types';

/** ページを開く先。手で直す必要がある失敗は、先に対処の方法を案内する */
export function openPageHref(page: PageRecord): string {
	const at = { bookId: page.projectId, pageId: page.id };
	const issues = openIssues(page);
	const kinds = issues.map((issue) => issue.kind);
	if (kinds.includes('failed') && page.correctionParameters.curve !== 50) {
		return hrefTo.failure('curve', at);
	}
	if (kinds.includes('frame')) return hrefTo.failure('detect', at);
	if (kinds.includes('split')) return hrefTo.failure('split', at);
	const curve = issues.find((issue) => issue.kind === 'curve');
	if (curve) return hrefTo.failure(curve.reason === 'model' ? 'model' : 'curve', at);
	return hrefTo.page(page.projectId, page.id);
}
