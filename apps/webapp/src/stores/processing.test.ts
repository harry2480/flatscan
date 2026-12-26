import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OcrOutput } from '@/ai/types';
import { db } from '@/storage/db';
import { updateSettings } from '@/storage/settings';
import { pageRecord } from '../../test/fixtures';
import { ocrPlaceOf, renderRequest, startOcr, stopServerOcr, useOcrQueue } from './processing';

const output: OcrOutput = { lines: [], confidence: 90, modelVersion: 'test' };
const { local, sent } = vi.hoisted(() => ({
	local: vi.fn<() => Promise<unknown>>(),
	sent: vi.fn<(signal: AbortSignal) => Promise<unknown>>(),
}));
vi.mock('@/ai/local-ocr', () => ({ getOcrEngine: () => ({ recognize: local }) }));
vi.mock('@/ai/server', async (original) => ({
	...(await original<typeof import('@/ai/server')>()),
	createServerOcr: () => ({
		recognize: (_image: Blob, _mode: string, signal: AbortSignal) => sent(signal),
	}),
}));
vi.mock('@/imaging/engine', () => ({ getImagingEngine: () => ({ findTables: async () => [] }) }));

const IDS = ['a', 'b', 'c'];
const statuses = () => useOcrQueue.getState().items.map((item) => item.status);
const useServer = (mode: 'local' | 'server') =>
	updateSettings({
		processingMode: mode,
		server: { url: 'https://ai.example', token: 'secret', tasks: ['ocr'] },
	});

beforeEach(async () => {
	local.mockReset().mockResolvedValue(output);
	sent.mockReset().mockResolvedValue(output);
	useOcrQueue.setState({ items: [], stopped: false });
	await db.images.add({ id: 'processed', blob: new Blob(['image']) });
	await db.pages.bulkAdd(IDS.map((id) => pageRecord({ id })));
	await useServer('server');
});
afterEach(() => Promise.all(db.tables.map((table) => table.clear())));

describe('文字の読み取り', () => {
	it('待っているページを、後から別のページで選んだサーバーへ送らない', async () => {
		let finish = () => {};
		local.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(output))));
		startOcr(['a', 'b'], 'mixed', 'local');
		await vi.waitFor(() => expect(local).toHaveBeenCalledTimes(1));

		startOcr(['c'], 'mixed', 'server');
		finish();

		await vi.waitFor(() => expect(statuses()).toEqual(['done', 'done', 'done']));
		expect(local).toHaveBeenCalledTimes(2);
		expect(sent).toHaveBeenCalledTimes(1);
		expect(IDS.map(ocrPlaceOf)).toEqual(['local', 'local', 'server']);
	});

	it('設定を「端末の中」に戻したら、送信を止め、続けても残りを送らない', async () => {
		sent.mockImplementationOnce(
			(signal) =>
				new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
		);
		startOcr(IDS, 'mixed', 'server');
		await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1));

		await useServer('local');
		stopServerOcr();
		await vi.waitFor(() => expect(statuses()).toEqual(['waiting', 'waiting', 'waiting']));
		useOcrQueue.getState().resume();

		await vi.waitFor(() => expect(statuses()).toEqual(['failed', 'failed', 'failed']));
		expect(sent).toHaveBeenCalledTimes(1);
		expect(local).not.toHaveBeenCalled();
	});
});

describe('renderRequest', () => {
	it('曲面補正に失敗したページは、やり直すまで補正なしで作る', () => {
		const size = { maxSide: 100, quality: 0.8 };
		const page = pageRecord();
		const correctionParameters = { ...page.correctionParameters, autoCurve: 100 };
		const failed = pageRecord({
			correctionParameters,
			issues: [{ kind: 'curve', reason: 'model' }],
		});

		expect(renderRequest({ ...page, correctionParameters }, size).correction.autoCurve).toBe(100);
		expect(renderRequest(failed, size).correction.autoCurve).toBe(0);
	});
});
