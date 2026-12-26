import { db } from './db';
import { type AppSettings, DEFAULT_SETTINGS } from './types';

export async function getSettings(): Promise<AppSettings> {
	return { ...DEFAULT_SETTINGS, ...(await db.settings.get('app')) };
}

export async function updateSettings(
	changes: Partial<Omit<AppSettings, 'id' | 'schemaVersion'>>,
): Promise<void> {
	await db.transaction('rw', db.settings, async () => {
		await db.settings.put({ ...(await getSettings()), ...changes });
	});
}
