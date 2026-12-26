import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/App';
import { hrefTo } from '@/lib/router';
import { DEFAULT_CORRECTION, type PageIssue } from '@/imaging/types';
import { db } from '@/storage/db';
import { createProject, updateProject } from '@/storage/library';
import { getSettings } from '@/storage/settings';
import type { PageRecord } from '@/storage/types';
import { reportSaveFailure, useSaveFailure } from '@/stores/save-failure';
import { useSelection } from '@/stores/selection';
import { useToast } from '@/stores/toast';
import { pageRecord } from '../test/fixtures';

async function click(name: string | RegExp) {
	const button = await screen.findByRole('button', { name });
	await act(async () => button.click());
}
const go = (href: string) =>
	act(async () => {
		location.hash = href;
		window.dispatchEvent(new HashChangeEvent('hashchange'));
	});

async function book(name: string, pages: Partial<PageRecord>[] = [{}]) {
	const id = await createProject(name);
	const records = pages.map((page, i) => pageRecord({ id: `${id}-${i}`, projectId: id, ...page }));
	await db.pages.bulkAdd(records);
	await updateProject(id, { pageIds: records.map((p) => p.id) });
	return { id, pageIds: records.map((p) => p.id) };
}
const pageIdsOf = async (id: string) => (await db.projects.get(id))?.pageIds;

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {},
	}));
	// jsdom にない機能。ここでは画像処理まで動かさない
	vi.stubGlobal('Worker', class {});
	vi.stubGlobal('OffscreenCanvas', class {});
	vi.stubGlobal('scrollTo', () => {});
	location.hash = '';
});
afterEach(async () => {
	act(() => useToast.setState({ message: null, undo: null }));
	useSelection.getState().clear();
	useSaveFailure.getState().close();
	vi.unstubAllGlobals();
	await Promise.all(db.tables.map((table) => table.clear()));
});

describe('本棚', () => {
	it('本を選んで削除し、元に戻せる', async () => {
		await book('住宅性能の基礎');
		render(<App />);
		await click('選択');
		await click(/住宅性能の基礎/);
		await click('削除');
		expect(await screen.findByText('1冊を削除しました')).toBeInTheDocument();
		await waitFor(() => expect(screen.queryByText('住宅性能の基礎')).not.toBeInTheDocument());

		await click('元に戻す');

		expect(await screen.findByText('住宅性能の基礎')).toBeInTheDocument();
	});
});

describe('ページ一覧', () => {
	it('確認が必要なページ数を知らせ、選んだページを削除して元に戻せる', async () => {
		const { id, pageIds } = await book('本', [{}, { issues: [{ kind: 'cut', sides: ['left'] }] }]);
		location.hash = hrefTo.book(id);
		render(<App />);
		expect(await screen.findByText('1ページだけ確認してください')).toBeInTheDocument();

		await click('選択');
		await click(/^1$/);
		await click('削除');
		await waitFor(async () => expect(await pageIdsOf(id)).toEqual([pageIds[1]]));
		await click('元に戻す');

		await waitFor(async () => expect(await pageIdsOf(id)).toEqual(pageIds));
	});
});

describe('ページの確認', () => {
	it('「このまま」にすると確認済みになり、元画像と補正値は変わらない', async () => {
		const finger: PageIssue = {
			kind: 'finger',
			dots: [{ x: 0.1, y: 0.5, r: 0.1 }],
			overText: true,
		};
		const { id, pageIds } = await book('本', [{ issues: [finger] }]);
		location.hash = hrefTo.page(id, pageIds[0]);
		render(<App />);
		expect(await screen.findByText('指が文字にかかっているようです')).toBeInTheDocument();

		await click('このまま');

		expect(await screen.findByText('指を残したままにします')).toBeInTheDocument();
		expect(await db.pages.get(pageIds[0])).toMatchObject({
			repairState: 'kept',
			repairMask: [],
			originalImageId: 'original',
			correctionParameters: DEFAULT_CORRECTION,
		});
	});
});

describe('並べ替え', () => {
	it('順番を変えて、1 つ前に戻せる', async () => {
		const { id, pageIds } = await book('本', [{}, {}]);
		location.hash = hrefTo.reorder(id);
		render(<App />);
		const first = await screen.findByRole('region', { name: '1ページ' });

		act(() => within(first).getByRole('button', { name: '後ろへ移動' }).click());
		await waitFor(async () => expect(await pageIdsOf(id)).toEqual([pageIds[1], pageIds[0]]));
		await click('1つ前に戻す');

		await waitFor(async () => expect(await pageIdsOf(id)).toEqual(pageIds));
	});
});

describe('設定', () => {
	const openServerForm = async (response: Response | Error) => {
		const fetch = vi.fn<typeof globalThis.fetch>(async () => {
			if (response instanceof Error) throw response;
			return response;
		});
		vi.stubGlobal('fetch', fetch);
		location.hash = hrefTo.plain('settings');
		render(<App />);
		await click('サーバー');
		fireEvent.change(screen.getByLabelText('サーバーのアドレス'), {
			target: { value: 'https://ai.example' },
		});
		fireEvent.change(screen.getByLabelText('アクセスキー'), { target: { value: 'secret' } });
		expect(fetch).not.toHaveBeenCalled();
		return fetch;
	};

	it('同意してつながることを確かめるまで、端末の中の処理のままにする', async () => {
		await openServerForm(new Response('', { status: 401 }));

		await click('送ることに同意');

		expect(await screen.findByRole('alert')).toHaveTextContent('アクセスキーが違います');
		expect((await getSettings()).processingMode).toBe('local');
	});

	it('つながったら設定を保存し、「端末の中」で元に戻せる', async () => {
		const fetch = await openServerForm(new Response('{}'));

		await click('送ることに同意');

		expect(await screen.findByText(/ai\.example/)).toBeInTheDocument();
		expect(fetch.mock.calls.map(([url]) => url)).toEqual(['https://ai.example/v1/status']);
		expect(await getSettings()).toMatchObject({
			processingMode: 'server',
			server: { url: 'https://ai.example', token: 'secret' },
		});

		await click('端末の中');
		await waitFor(async () => expect((await getSettings()).processingMode).toBe('local'));
	});
});

describe('サーバーでの処理', () => {
	it('端末の中の設定では、サーバーへ送るボタンを出さない', async () => {
		const { id, pageIds } = await book('本');
		location.hash = hrefTo.page(id, pageIds[0]);
		render(<App />);

		await click('ゆがみ');

		expect(screen.getByLabelText('自動の強さ')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /サーバー/ })).not.toBeInTheDocument();
	});

	it('失敗しても自動で切り替えず、端末の中での処理を利用者が選ぶ', async () => {
		const { id, pageIds } = await book('本', [{ curveGrid: [1] }]);
		location.hash = hrefTo.failure('offline', { bookId: id, pageId: pageIds[0] });
		render(<App />);
		expect(await db.pages.get(pageIds[0])).toMatchObject({ curveGrid: [1] });

		await click('端末の中で処理する');

		await waitFor(async () =>
			expect(await db.pages.get(pageIds[0])).toMatchObject({
				curveGrid: null,
				correctionParameters: { autoCurve: 100 },
			}),
		);
	});
});

describe('問題が起きたとき', () => {
	it('保存に失敗したら知らせ、空きを作ってから再試行できる', async () => {
		const { id } = await book('本');
		location.hash = hrefTo.export(id);
		render(<App />);
		await screen.findByRole('heading', { name: '出力' });
		const retry = vi.fn();
		act(() => reportSaveFailure(new DOMException('', 'QuotaExceededError'), retry));
		expect(screen.getByText(/保存容量が足りません/)).toBeInTheDocument();

		await go(hrefTo.plain('full'));
		expect(screen.queryByText('変更を保存できませんでした')).not.toBeInTheDocument();
		await go(hrefTo.export(id));
		await click('もう一度保存する');

		expect(retry).toHaveBeenCalledOnce();
		expect(screen.queryByText('変更を保存できませんでした')).not.toBeInTheDocument();
	});

	it('処理が途中のページがあれば、続きから再開することを知らせる', async () => {
		await book('本', [{ processingStatus: 'pending' }, {}]);
		render(<App />);
		expect(
			await screen.findByRole('heading', { name: '前回の続きから再開します' }),
		).toBeInTheDocument();
		expect(screen.getByText(/撮影した2ページは残っています/)).toBeInTheDocument();
	});

	it('画像処理に対応していないブラウザでは、使える機能を示す', () => {
		vi.stubGlobal('OffscreenCanvas', undefined);
		render(<App />);
		expect(
			screen.getByRole('heading', { name: 'このブラウザでは使えない機能があります' }),
		).toBeInTheDocument();
	});
});
