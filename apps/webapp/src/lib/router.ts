import { useSyncExternalStore } from 'react';

export type FailureKind =
	'detect' | 'split' | 'curve' | 'model' | 'offline' | 'timeout' | 'server' | 'denied' | 'disabled';

const BOOK_VIEWS = ['reorder', 'export'] as const;
const PAGE_VIEWS = ['crop', 'tone', 'mask', 'text'] as const;
const PLAIN_VIEWS = ['search', 'settings', 'backup', 'progress', 'full'] as const;
const FAILURES: readonly string[] = [
	'detect',
	'split',
	'curve',
	'model',
	'offline',
	'timeout',
	'server',
	'denied',
	'disabled',
] satisfies FailureKind[];

export type PageView = (typeof PAGE_VIEWS)[number];

/** 取り込みと撮影で、ページを入れる場所 */
export interface Destination {
	bookId?: string;
	folderId?: string;
	after?: string;
	replace?: string;
}

export type Route =
	| { name: 'home'; folderId: string | null; selecting: boolean }
	| { name: 'book'; bookId: string }
	| { name: (typeof BOOK_VIEWS)[number]; bookId: string }
	| { name: 'page'; bookId: string; pageId: string }
	| { name: PageView; bookId: string; pageId: string }
	| { name: 'capture' | 'import'; to: Destination }
	| { name: (typeof PLAIN_VIEWS)[number] }
	| { name: 'failure'; kind: FailureKind; bookId?: string; pageId?: string };

const includes = <T extends string>(list: readonly T[], value: string | undefined): value is T =>
	list.includes(value as T);

const query = (values: Record<string, string | undefined>) => {
	const params = new URLSearchParams(
		Object.entries(values).filter((entry): entry is [string, string] => Boolean(entry[1])),
	).toString();
	return params && `?${params}`;
};

export function parseRoute(hash: string): Route {
	const [path, search] = hash.replace(/^#\/?/, '').split('?');
	const params = new URLSearchParams(search);
	const get = (key: string) => params.get(key) ?? undefined;
	const [head, id, view, pageId, tool] = path.split('/').map(decodeURIComponent);

	if (head === 'folder' && id) return { name: 'home', folderId: id, selecting: false };
	if (head === 'book' && id) {
		if (view === 'page' && pageId) {
			return includes(PAGE_VIEWS, tool)
				? { name: tool, bookId: id, pageId }
				: { name: 'page', bookId: id, pageId };
		}
		if (includes(BOOK_VIEWS, view)) return { name: view, bookId: id };
		return { name: 'book', bookId: id };
	}
	if (head === 'capture' || head === 'import') {
		return {
			name: head,
			to: {
				bookId: get('book'),
				folderId: get('folder'),
				after: get('after'),
				replace: get('replace'),
			},
		};
	}
	if (head === 'failure' && FAILURES.includes(id)) {
		return {
			name: 'failure',
			kind: id as FailureKind,
			bookId: get('book'),
			pageId: get('page'),
		};
	}
	if (includes(PLAIN_VIEWS, head)) return { name: head };
	return { name: 'home', folderId: null, selecting: get('select') !== undefined };
}

export const hrefTo = {
	home: (folderId: string | null = null) => (folderId ? `#/folder/${folderId}` : '#/'),
	selectBooks: () => '#/?select=1',
	book: (bookId: string) => `#/book/${bookId}`,
	reorder: (bookId: string) => `#/book/${bookId}/reorder`,
	export: (bookId: string) => `#/book/${bookId}/export`,
	page: (bookId: string, pageId: string, view?: PageView) =>
		`#/book/${bookId}/page/${pageId}${view ? `/${view}` : ''}`,
	capture: (to: Destination = {}) =>
		`#/capture${query({ book: to.bookId, folder: to.folderId, after: to.after, replace: to.replace })}`,
	import: (to: Destination = {}) =>
		`#/import${query({ book: to.bookId, folder: to.folderId, after: to.after, replace: to.replace })}`,
	failure: (kind: FailureKind, page?: { bookId: string; pageId: string }) =>
		`#/failure/${kind}${query({ book: page?.bookId, page: page?.pageId })}`,
	plain: (name: (typeof PLAIN_VIEWS)[number]) => `#/${name}`,
};

export function navigate(href: string, { replace = false } = {}): void {
	if (replace) location.replace(href);
	else location.hash = href;
}

const subscribe = (notify: () => void) => {
	window.addEventListener('hashchange', notify);
	return () => window.removeEventListener('hashchange', notify);
};

export function useHash(): string {
	return useSyncExternalStore(subscribe, () => location.hash);
}
