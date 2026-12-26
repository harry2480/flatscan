import { db } from './db';
import { listProjects } from './library';

export interface SearchHit {
	projectId: string;
	pageId: string;
	bookName: string;
	pageNumber: number;
	before: string;
	match: string;
	after: string;
}

const CONTEXT = 24;

/** 読み取った文字から探す。改行をまたぐ言葉も見つける */
export async function searchText(query: string): Promise<SearchHit[]> {
	const needle = query.trim().toLowerCase();
	if (!needle) return [];
	const results = new Map((await db.ocrResults.toArray()).map((r) => [r.id, r]));
	const hits: SearchHit[] = [];
	for (const project of await listProjects()) {
		const pages = await db.pages.bulkGet(project.pageIds);
		pages.forEach((page, index) => {
			const text = page?.ocrResultId ? results.get(page.ocrResultId)?.text : undefined;
			if (!page || !text) return;
			const flat = text.replace(/\s*\n\s*/g, '');
			const at = flat.toLowerCase().indexOf(needle);
			if (at < 0) return;
			const from = Math.max(0, at - CONTEXT);
			const to = at + needle.length;
			hits.push({
				projectId: project.id,
				pageId: page.id,
				bookName: project.name,
				pageNumber: index + 1,
				before: (from > 0 ? '…' : '') + flat.slice(from, at),
				match: flat.slice(at, to),
				after: flat.slice(to, to + CONTEXT) + (to + CONTEXT < flat.length ? '…' : ''),
			});
		});
	}
	return hits;
}
