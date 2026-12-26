/** OS で使えない文字を除いたファイル名 */
export function safeFileName(name: string): string {
	const cleaned = [...name]
		.map((c) => (/[\\/:*?"<>|]/.test(c) || c.charCodeAt(0) < 32 ? '_' : c))
		.join('')
		.replace(/^[.\s]+|[.\s]+$/g, '')
		.slice(0, 100);
	return cleaned || 'スキャン';
}
