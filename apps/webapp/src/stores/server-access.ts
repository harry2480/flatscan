import { type ServerConfig, ServerError } from '@/ai/server';
import { getSettings } from '@/storage/settings';
import type { AppSettings, ServerTask } from '@/storage/types';

export const usesServer = (settings: AppSettings, task: ServerTask): boolean =>
	settings.processingMode === 'server' && settings.server.tasks.includes(task);

/**
 * 画像を送る直前に呼ぶ。処理を待つ間に設定が変わっていたら、送らずに失敗とする。
 * 端末の中での処理に切り替えるかどうかは、利用者が選ぶ。
 */
export async function getServerFor(task: ServerTask): Promise<ServerConfig> {
	const settings = await getSettings();
	if (!usesServer(settings, task)) throw new ServerError('disabled');
	return settings.server;
}
