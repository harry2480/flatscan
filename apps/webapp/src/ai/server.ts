import type { CurveGrid } from '@/imaging/types';
import { type OcrEngine, OcrError, type OcrOutput } from './types';

export interface ServerConfig {
	url: string;
	token: string;
}

/** denied はアクセスキーが違うとき、disabled は設定でサーバーを使わないとき */
export type ServerFailure = 'offline' | 'timeout' | 'server' | 'denied' | 'disabled';

export class ServerError extends Error {
	constructor(readonly reason: ServerFailure) {
		super(`サーバーで処理できませんでした（${reason}）`);
		this.name = 'ServerError';
	}
}

const TIMEOUT_MS = 60_000;

/** 途中で盗み見られないよう、同じ端末のサーバー以外は https だけを使う */
export function isAllowedServer(url: string): boolean {
	if (!URL.canParse(url)) return false;
	const { protocol, hostname } = new URL(url);
	const own = hostname === 'localhost' || hostname === '127.0.0.1';
	return protocol === 'https:' || (protocol === 'http:' && own);
}

async function call(
	{ url, token }: ServerConfig,
	path: string,
	body: FormData | null,
	signal?: AbortSignal,
): Promise<Response> {
	if (!isAllowedServer(url)) throw new ServerError('server');
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	let response: Response;
	try {
		response = await fetch(`${url.replace(/\/+$/, '')}/v1/${path}`, {
			method: body ? 'POST' : 'GET',
			body,
			headers: { Authorization: `Bearer ${token}` },
			signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
			cache: 'no-store',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			// 別の場所へ転送されて、画像やアクセスキーが渡るのを防ぐ
			redirect: 'error',
		});
	} catch {
		signal?.throwIfAborted();
		throw new ServerError(timeout.aborted ? 'timeout' : 'offline');
	}
	if (response.ok) return response;
	if (response.status === 401) throw new ServerError('denied');
	throw new ServerError(response.status === 504 ? 'timeout' : 'server');
}

/** 本文を受け取る途中で切れたときも、同じ種類の失敗として扱う */
async function read<T>(body: Promise<T>, signal?: AbortSignal): Promise<T> {
	try {
		return await body;
	} catch (error) {
		signal?.throwIfAborted();
		const late = error instanceof DOMException && error.name === 'TimeoutError';
		throw new ServerError(late ? 'timeout' : 'offline');
	}
}

function form(files: Record<string, Blob>): FormData {
	const data = new FormData();
	// 元のファイル名は送らない
	for (const [name, blob] of Object.entries(files)) data.append(name, blob, name);
	return data;
}

/** つながるかと、アクセスキーが合っているかを確かめる。画像は送らない */
export async function checkServer(config: ServerConfig, signal: AbortSignal): Promise<void> {
	await call(config, 'status', null, signal);
}

export async function findCurveOnServer(
	config: ServerConfig,
	image: Blob,
	signal: AbortSignal,
): Promise<CurveGrid> {
	const response = await call(config, 'curve', form({ image }), signal);
	const { grid } = await read<{ grid: CurveGrid }>(response.json(), signal);
	return grid;
}

/** mask は白い部分を修復する */
export async function repairOnServer(
	config: ServerConfig,
	image: Blob,
	mask: Blob,
	signal: AbortSignal,
): Promise<Blob> {
	const response = await call(config, 'repair', form({ image, mask }), signal);
	const repaired = await read(response.blob(), signal);
	if (!repaired.type.startsWith('image/')) throw new ServerError('server');
	return repaired;
}

/** 縦書き・横書きと言語は、サーバーのモデルが自動で見分ける */
export function createServerOcr(config: ServerConfig): OcrEngine {
	return {
		async recognize(image, _mode, signal) {
			const response = await call(config, 'ocr', form({ image }), signal);
			const output = await read<OcrOutput>(response.json(), signal);
			if (!Array.isArray(output.lines)) throw new OcrError('failed');
			return output;
		},
	};
}
