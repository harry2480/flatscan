export function formatBytes(bytes: number): string {
	if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)}GB`;
	if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)}MB`;
	return `${Math.ceil(bytes / 1024)}KB`;
}

/** 新しい本の仮の名前 */
export function defaultBookName(date = new Date()): string {
	return `${date.getMonth() + 1}月${date.getDate()}日の撮影`;
}

export function dateStamp(date = new Date()): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}
