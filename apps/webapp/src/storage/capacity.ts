export interface Capacity {
	usage: number;
	quota: number;
}

/** 残りがこれを下回ると、撮影の前に警告する */
const MIN_FREE_BYTES = 100 * 1024 * 1024;

export async function getCapacity(): Promise<Capacity | null> {
	if (!navigator.storage?.estimate) return null;
	const { usage, quota } = await navigator.storage.estimate();
	return usage === undefined || !quota ? null : { usage, quota };
}

export function isAlmostFull({ usage, quota }: Capacity): boolean {
	return quota - usage < MIN_FREE_BYTES || usage / quota > 0.95;
}

/** ブラウザが自動でデータを消さないように頼む。断られても使い続けられる */
export async function requestPersistence(): Promise<void> {
	await navigator.storage?.persist?.().catch(() => false);
}

export function isQuotaError(error: unknown): boolean {
	if (typeof error !== 'object' || error === null || !('name' in error)) return false;
	const inner = 'inner' in error ? error.inner : undefined;
	return error.name === 'QuotaExceededError' || (inner !== error && isQuotaError(inner));
}
