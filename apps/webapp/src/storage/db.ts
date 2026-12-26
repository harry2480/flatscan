import { Dexie, type EntityTable } from 'dexie';
import { migrateRecord } from './migrate';
import type { AppSettings, Folder, ImageRecord, OcrResult, PageRecord, Project } from './types';

class FlatScanDatabase extends Dexie {
	folders!: EntityTable<Folder, 'id'>;
	projects!: EntityTable<Project, 'id'>;
	pages!: EntityTable<PageRecord, 'id'>;
	images!: EntityTable<ImageRecord, 'id'>;
	ocrResults!: EntityTable<OcrResult, 'id'>;
	settings!: EntityTable<AppSettings, 'id'>;

	constructor() {
		super('flatscan');
		this.version(1).stores({
			folders: 'id, name',
			projects: 'id, folderId, updatedAt',
			pages: 'id, projectId, processingStatus',
			images: 'id',
			ocrResults: 'id, pageId',
			settings: 'id',
		});
		this.version(2).upgrade(async (tx) => {
			for (const name of ['folders', 'projects', 'pages', 'ocrResults', 'settings']) {
				await tx.table(name).toCollection().modify(migrateRecord);
			}
		});
	}
}

export const db = new FlatScanDatabase();

export const newId = (): string => crypto.randomUUID();
