import { describe, expect, it } from 'vitest';
import { hrefTo, parseRoute } from './router';

describe('parseRoute', () => {
	it.each([
		['', { name: 'home', folderId: null, selecting: false }],
		[hrefTo.home('f1'), { name: 'home', folderId: 'f1', selecting: false }],
		[hrefTo.selectBooks(), { name: 'home', folderId: null, selecting: true }],
		[hrefTo.book('b1'), { name: 'book', bookId: 'b1' }],
		[hrefTo.export('b1'), { name: 'export', bookId: 'b1' }],
		[hrefTo.page('b1', 'p1'), { name: 'page', bookId: 'b1', pageId: 'p1' }],
		[hrefTo.page('b1', 'p1', 'mask'), { name: 'mask', bookId: 'b1', pageId: 'p1' }],
		[hrefTo.plain('settings'), { name: 'settings' }],
		['#/unknown', { name: 'home', folderId: null, selecting: false }],
		['#/failure/unknown', { name: 'home', folderId: null, selecting: false }],
	])('%s を読み取る', (hash, expected) => {
		expect(parseRoute(hash)).toEqual(expected);
	});

	it('撮影でページを入れる場所を往復できる', () => {
		expect(parseRoute(hrefTo.capture({ bookId: 'b1', replace: 'p1' }))).toEqual({
			name: 'capture',
			to: { bookId: 'b1', replace: 'p1', after: undefined, folderId: undefined },
		});
	});
});
