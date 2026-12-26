import { db, newId } from './db';
import { type Folder, type Project, SCHEMA_VERSION } from './types';

export async function createProject(name: string, folderId: string | null = null): Promise<string> {
	const now = Date.now();
	const project: Project = {
		id: newId(),
		name,
		folderId,
		createdAt: now,
		updatedAt: now,
		pageIds: [],
		ignoredGaps: [],
		deletedAt: null,
		schemaVersion: SCHEMA_VERSION,
	};
	await db.projects.add(project);
	return project.id;
}

export async function listProjects(): Promise<Project[]> {
	return (await db.projects.toArray()).filter((p) => p.deletedAt === null);
}

export async function updateProject(
	id: string,
	changes: Partial<Pick<Project, 'name' | 'pageIds' | 'ignoredGaps'>>,
): Promise<void> {
	await db.projects.update(id, { ...changes, updatedAt: Date.now() });
}

/** 移動の取り消しに使う、移動前のフォルダを返す */
export async function moveProjects(
	ids: string[],
	folderId: string | null,
): Promise<Map<string, string | null>> {
	return db.transaction('rw', db.projects, async () => {
		const before = new Map<string, string | null>();
		for (const project of await db.projects.bulkGet(ids)) {
			if (project) before.set(project.id, project.folderId);
		}
		await db.projects.where('id').anyOf(ids).modify({ folderId });
		return before;
	});
}

export async function restoreFolders(before: Map<string, string | null>): Promise<void> {
	await db.transaction('rw', db.projects, async () => {
		for (const [id, folderId] of before) await db.projects.update(id, { folderId });
	});
}

/** 画像は共有し、本とページの情報だけを複製する */
export async function duplicateProjects(ids: string[]): Promise<string[]> {
	return db.transaction('rw', db.projects, db.pages, db.ocrResults, async () => {
		const created: string[] = [];
		for (const project of await db.projects.bulkGet(ids)) {
			if (!project) continue;
			const now = Date.now();
			const id = newId();
			const pageIds: string[] = [];
			for (const page of await db.pages.bulkGet(project.pageIds)) {
				if (!page) continue;
				const pageId = newId();
				let ocrResultId: string | null = null;
				const ocr = page.ocrResultId ? await db.ocrResults.get(page.ocrResultId) : undefined;
				if (ocr) {
					ocrResultId = newId();
					await db.ocrResults.add({ ...ocr, id: ocrResultId, pageId });
				}
				await db.pages.add({ ...page, id: pageId, projectId: id, ocrResultId });
				pageIds.push(pageId);
			}
			await db.projects.add({
				...project,
				id,
				name: `${project.name}のコピー`,
				createdAt: now,
				updatedAt: now,
				pageIds,
			});
			created.push(id);
		}
		return created;
	});
}

/** 取り消せるように印だけを付ける。実際に消すのは collectGarbage */
export async function deleteProjects(ids: string[]): Promise<void> {
	await db.projects.where('id').anyOf(ids).modify({ deletedAt: Date.now() });
}

export async function restoreProjects(ids: string[]): Promise<void> {
	await db.projects.where('id').anyOf(ids).modify({ deletedAt: null });
}

export async function createFolder(name: string): Promise<string> {
	const folder: Folder = {
		id: newId(),
		name,
		createdAt: Date.now(),
		schemaVersion: SCHEMA_VERSION,
	};
	await db.folders.add(folder);
	return folder.id;
}

export async function renameFolder(id: string, name: string): Promise<void> {
	await db.folders.update(id, { name });
}

/** フォルダだけを消し、中の本は本棚に戻す。返した関数で元に戻せる */
export async function deleteFolder(id: string): Promise<() => Promise<void>> {
	return db.transaction('rw', db.folders, db.projects, async () => {
		const folder = await db.folders.get(id);
		const inside = await db.projects.where('folderId').equals(id).primaryKeys();
		await db.projects.where('folderId').equals(id).modify({ folderId: null });
		await db.folders.delete(id);
		return () =>
			db.transaction('rw', db.folders, db.projects, async () => {
				if (!folder) return;
				await db.folders.put(folder);
				await db.projects.where('id').anyOf(inside).modify({ folderId: id });
			});
	});
}

async function collect(keepUnlisted: boolean): Promise<void> {
	await db.transaction('rw', [db.projects, db.pages, db.images, db.ocrResults], async () => {
		const projects = await db.projects.toArray();
		const deleted = projects.filter((p) => p.deletedAt !== null).map((p) => p.id);
		await db.projects.bulkDelete(deleted);
		const alive = projects.filter((p) => p.deletedAt === null);
		const aliveIds = new Set(alive.map((p) => p.id));
		const listed = new Set(alive.flatMap((p) => p.pageIds));

		const pages = await db.pages.toArray();
		const kept = pages.filter((p) => (keepUnlisted ? aliveIds.has(p.projectId) : listed.has(p.id)));
		const keptIds = new Set(kept.map((p) => p.id));
		await db.pages.bulkDelete(pages.filter((p) => !keptIds.has(p.id)).map((p) => p.id));

		const images = new Set(
			kept.flatMap((p) => [p.originalImageId, p.processedImageId, p.thumbnailId]),
		);
		await db.images.bulkDelete(
			(await db.images.toCollection().primaryKeys()).filter((id) => !images.has(id)),
		);
		const results = new Set(kept.map((p) => p.ocrResultId));
		await db.ocrResults.bulkDelete(
			(await db.ocrResults.toCollection().primaryKeys()).filter((id) => !results.has(id)),
		);
	});
}

/** 元に戻せなくなった本を消し、容量を空ける */
export const purgeDeletedProjects = (): Promise<void> => collect(true);

/** 起動時に、どの本からも使われていないページと画像も消す */
export const collectGarbage = (): Promise<void> => collect(false);
