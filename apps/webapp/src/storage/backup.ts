import { db, newId } from './db';
import { migrateRecord } from './migrate';
import { imageIdsOfPage } from './pages';
import {
	type Folder,
	type ImageRecord,
	type OcrResult,
	type PageRecord,
	type Project,
	SCHEMA_VERSION,
} from './types';

/**
 * バックアップファイルの形式。
 *   識別子 8 バイト ＋ 目録の長さ 4 バイト ＋ 目録（JSON） ＋ 画像を並べたもの
 * JSZip は全体をメモリに載せるため、大きな本棚で失敗する。
 * Blob をつなぐ形なら、画像を読み込まずに書き出しと復元ができる。
 */
const MAGIC = 'FLATSCN1';
const HEADER_SIZE = 12;

interface Manifest {
	schemaVersion: number;
	createdAt: number;
	folders: Folder[];
	projects: Project[];
	pages: PageRecord[];
	ocrResults: OcrResult[];
	images: { id: string; type: string; offset: number; size: number }[];
}

export interface BackupSummary {
	projectCount: number;
	pageCount: number;
	folderCount: number;
	size: number;
}

export interface OpenedBackup extends BackupSummary {
	restore: () => Promise<void>;
}

export class BackupError extends Error {
	constructor(readonly reason: 'format' | 'version' | 'truncated') {
		super(`バックアップを読み込めません（${reason}）`);
		this.name = 'BackupError';
	}
}

async function readAll(projectIds?: string[]) {
	const all = (await db.projects.toArray()).filter((p) => p.deletedAt === null);
	const projects = projectIds ? all.filter((p) => projectIds.includes(p.id)) : all;
	const pages = (await db.pages.bulkGet(projects.flatMap((p) => p.pageIds))).filter(
		(p) => p !== undefined,
	);
	const folderIds = new Set(projects.map((p) => p.folderId));
	const folders = (await db.folders.toArray()).filter((f) => !projectIds || folderIds.has(f.id));
	const ocrResults = (
		await db.ocrResults.bulkGet(pages.flatMap((p) => p.ocrResultId ?? []))
	).filter((r) => r !== undefined);
	return { projects, pages, folders, ocrResults };
}

const imageIdsOf = (pages: PageRecord[]) => [...new Set(pages.flatMap(imageIdsOfPage))];

export async function summarizeLibrary(): Promise<BackupSummary> {
	return db.transaction(
		'r',
		[db.projects, db.pages, db.folders, db.ocrResults, db.images],
		async () => {
			const { projects, pages, folders } = await readAll();
			let size = 0;
			for (const id of imageIdsOf(pages)) size += (await db.images.get(id))?.blob.size ?? 0;
			return {
				projectCount: projects.length,
				pageCount: pages.length,
				folderCount: folders.length,
				size,
			};
		},
	);
}

/** 本を指定しないと、すべての本を書き出す */
export async function createBackup(projectIds?: string[]): Promise<Blob> {
	return db.transaction(
		'r',
		[db.projects, db.pages, db.folders, db.ocrResults, db.images],
		async () => {
			const { projects, pages, folders, ocrResults } = await readAll(projectIds);
			const images: Manifest['images'] = [];
			const blobs: Blob[] = [];
			let offset = 0;
			for (const id of imageIdsOf(pages)) {
				const blob = (await db.images.get(id))?.blob;
				if (!blob) throw new Error('画像が見つかりません');
				images.push({ id, type: blob.type, offset, size: blob.size });
				blobs.push(blob);
				offset += blob.size;
			}
			const manifest: Manifest = {
				schemaVersion: SCHEMA_VERSION,
				createdAt: Date.now(),
				folders,
				projects,
				pages,
				ocrResults,
				images,
			};
			const json = new TextEncoder().encode(JSON.stringify(manifest));
			const length = new DataView(new ArrayBuffer(4));
			length.setUint32(0, json.byteLength);
			return new Blob([MAGIC, length.buffer, json, ...blobs], { type: 'application/octet-stream' });
		},
	);
}

async function readManifest(file: Blob): Promise<{ manifest: Manifest; body: number }> {
	const header = await file.slice(0, HEADER_SIZE).arrayBuffer();
	if (header.byteLength < HEADER_SIZE || new TextDecoder().decode(header.slice(0, 8)) !== MAGIC) {
		throw new BackupError('format');
	}
	const body = HEADER_SIZE + new DataView(header).getUint32(8);
	let manifest: Manifest;
	try {
		manifest = JSON.parse(await file.slice(HEADER_SIZE, body).text());
	} catch {
		throw new BackupError('truncated');
	}
	if (manifest.schemaVersion > SCHEMA_VERSION) throw new BackupError('version');
	for (const list of [manifest.folders, manifest.projects, manifest.pages, manifest.ocrResults]) {
		list.forEach(migrateRecord);
	}
	const last = manifest.images.at(-1);
	if (last && body + last.offset + last.size > file.size) throw new BackupError('truncated');
	return { manifest, body };
}

/** 中身を確かめてから開く。restore を呼ぶまで保存データは変わらない */
export async function openBackup(file: Blob): Promise<OpenedBackup> {
	const { manifest, body } = await readManifest(file);
	return {
		projectCount: manifest.projects.length,
		pageCount: manifest.pages.length,
		folderCount: manifest.folders.length,
		size: file.size,
		restore: () => restoreManifest(file, manifest, body),
	};
}

/** 今ある本を消さずに追加する。途中で失敗したら 1 件も追加しない */
async function restoreManifest(file: Blob, manifest: Manifest, body: number): Promise<void> {
	const ids = new Map<string, string>();
	const renew = (id: string): string => {
		const known = ids.get(id);
		if (known) return known;
		const created = newId();
		ids.set(id, created);
		return created;
	};
	const renewOrNull = (id: string | null) => (id === null ? null : renew(id));

	// 書き込みの途中でファイルを読むと IndexedDB の取引が終わるため、先に読み終える
	const images: ImageRecord[] = [];
	for (const image of manifest.images) {
		const start = body + image.offset;
		const bytes = await file.slice(start, start + image.size).arrayBuffer();
		images.push({ id: renew(image.id), blob: new Blob([bytes], { type: image.type }) });
	}

	await db.transaction(
		'rw',
		[db.projects, db.pages, db.folders, db.ocrResults, db.images],
		async () => {
			const existing = new Map((await db.folders.toArray()).map((f) => [f.name, f.id]));
			for (const folder of manifest.folders) {
				const same = existing.get(folder.name);
				if (same) ids.set(folder.id, same);
				else await db.folders.add({ ...folder, id: renew(folder.id) });
			}
			await db.images.bulkAdd(images);
			await db.pages.bulkAdd(
				manifest.pages.map((page) => ({
					...page,
					id: renew(page.id),
					projectId: renew(page.projectId),
					originalImageId: renew(page.originalImageId),
					processedImageId: renewOrNull(page.processedImageId),
					thumbnailId: renewOrNull(page.thumbnailId),
					repairedImageId: renewOrNull(page.repairedImageId),
					ocrResultId: renewOrNull(page.ocrResultId),
				})),
			);
			await db.ocrResults.bulkAdd(
				manifest.ocrResults.map((result) => ({
					...result,
					id: renew(result.id),
					pageId: renew(result.pageId),
				})),
			);
			await db.projects.bulkAdd(
				manifest.projects.map((project) => ({
					...project,
					id: renew(project.id),
					folderId: renewOrNull(project.folderId),
					pageIds: project.pageIds.map(renew),
				})),
			);
		},
	);
}
