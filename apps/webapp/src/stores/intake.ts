import { defaultBookName } from '@/lib/format';
import type { Destination } from '@/lib/router';
import { createProject, updateProject } from '@/storage/library';
import { addPages, type NewImage } from '@/storage/pages';
import { db } from '@/storage/db';
import { getSettings } from '@/storage/settings';
import type { CaptureMode } from '@/storage/types';
import { useRenderQueue } from './processing';

export interface IntakeResult {
	bookId: string;
	pageIds: string[];
	/** 追加する前のページの並び。撮り直しを取り消すときに使う */
	before: string[];
}

/** 元画像を保存し、補正の順番待ちに入れる。本がまだなければ作る */
export async function intake(
	images: NewImage[],
	to: Destination,
	mode: CaptureMode,
): Promise<IntakeResult> {
	const { defaultColorMode: colorMode } = await getSettings();
	const existing = to.bookId ? await db.projects.get(to.bookId) : undefined;
	const bookId =
		existing && existing.deletedAt === null
			? existing.id
			: await createProject(defaultBookName(), to.folderId ?? null);
	const pageIds = await addPages(bookId, images, {
		mode,
		position: to.replace ? { replace: to.replace } : to.after ? { after: to.after } : 'end',
		colorMode,
	});
	useRenderQueue.getState().add(pageIds);
	return { bookId, pageIds, before: existing?.pageIds ?? [] };
}

/** 撮った 1 枚を本から外す。見開きで 2 ページに分かれていれば両方外す */
export async function removeShot({ bookId, pageIds }: IntakeResult): Promise<void> {
	const [project, shot] = await Promise.all([db.projects.get(bookId), db.pages.get(pageIds[0])]);
	if (!project || !shot) return;
	const pages = await db.pages.bulkGet(project.pageIds);
	await updateProject(bookId, {
		pageIds: pages.flatMap((p) => (p && p.originalImageId !== shot.originalImageId ? [p.id] : [])),
	});
}
