import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkServer, createServerOcr, isAllowedServer, repairOnServer } from './server';

const config = { url: 'https://ai.example/', token: 'secret' };
const { signal } = new AbortController();
const image = new Blob(['image']);

function respond(response: Response | Error) {
	const fetchMock = vi.fn<typeof fetch>(async () => {
		if (response instanceof Error) throw response;
		return response;
	});
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe('isAllowedServer', () => {
	it('https と、同じ端末のサーバーだけを許す', () => {
		expect(isAllowedServer('https://ai.example')).toBe(true);
		expect(isAllowedServer('http://localhost:8000')).toBe(true);
		expect(isAllowedServer('http://ai.example')).toBe(false);
		expect(isAllowedServer('http://localhost.evil.example')).toBe(false);
		expect(isAllowedServer('ai.example')).toBe(false);
	});
});

describe('サーバーへの依頼', () => {
	it('アクセスキーを付け、転送を許さずに送る', async () => {
		const headers = { 'Content-Type': 'image/jpeg' };
		const fetchMock = respond(new Response('done', { headers }));

		await repairOnServer(config, image, new Blob(['mask']), signal);

		const [url, options] = fetchMock.mock.calls[0];
		expect(url).toBe('https://ai.example/v1/repair');
		expect(options).toMatchObject({
			method: 'POST',
			headers: { Authorization: 'Bearer secret' },
			redirect: 'error',
			credentials: 'omit',
		});
		expect([...(options?.body as FormData).keys()]).toEqual(['image', 'mask']);
	});

	it.each([
		[new TypeError('Failed to fetch'), 'offline'],
		[new Response('', { status: 401 }), 'denied'],
		[new Response('', { status: 504 }), 'timeout'],
		[new Response('', { status: 500 }), 'server'],
	])('失敗の種類を見分ける（%#）', async (response, reason) => {
		respond(response);

		await expect(checkServer(config, signal)).rejects.toMatchObject({ reason });
	});

	it('暗号化されない接続では何も送らない', async () => {
		const fetchMock = respond(new Response());

		await expect(checkServer({ ...config, url: 'http://ai.example' }, signal)).rejects.toThrow();
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('画像ではない返事を、修復した画像として扱わない', async () => {
		respond(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }));

		await expect(repairOnServer(config, image, image, signal)).rejects.toMatchObject({
			reason: 'server',
		});
	});

	it('中止したら、サーバーの失敗とは区別する', async () => {
		respond(new TypeError('aborted'));
		const controller = new AbortController();
		controller.abort();

		await expect(
			createServerOcr(config).recognize(image, 'mixed', controller.signal),
		).rejects.toMatchObject({ name: 'AbortError' });
	});
});
