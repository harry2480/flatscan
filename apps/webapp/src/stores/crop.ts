import type { Quad } from '@/imaging/types';
import { db } from '@/storage/db';
import { updateProject } from '@/storage/library';
import { addOtherSide, type PageEdit } from '@/storage/pages';
import type { PageRecord } from '@/storage/types';
import { applyEdit, useRenderQueue } from './processing';
import { saving } from './save-failure';

/** 同じ写真から分けた、反対側のページ */
async function findOtherSide(page: PageRecord): Promise<PageRecord | undefined> {
	if (!page.splitParameters) return undefined;
	const project = await db.projects.get(page.projectId);
	const pages = await db.pages.bulkGet(project?.pageIds ?? []);
	return pages.find(
		(p) =>
			p?.originalImageId === page.originalImageId &&
			p.splitParameters !== null &&
			p.splitParameters.side !== page.splitParameters?.side,
	);
}

/**
 * 切り抜く範囲を決める。見開きは左右の両方に反映し、
 * 1 ページにしたときは反対側のページを外す。外したときは元に戻す関数を返す。
 */
export async function applyCrop(
	page: PageRecord,
	corners: Quad,
	splitRatio: number | null,
): Promise<{ undoRemoval?: () => Promise<void> }> {
	const otherSide = await findOtherSide(page);
	const edit = (p: PageRecord): PageEdit => ({
		cropParameters: {
			corners,
			detected: p.cropParameters?.detected ?? { corners, splitRatio: splitRatio ?? 0.5 },
		},
		splitParameters:
			splitRatio === null ? null : { side: p.splitParameters?.side ?? 'left', ratio: splitRatio },
		// 範囲が変わると、前に塗った場所と確認項目は合わなくなる
		curveGrid: null,
		repairMask: [],
		repairedImageId: null,
		repairState: 'none',
		issues: [],
		resolvedIssues: [],
	});

	if (splitRatio !== null) {
		await applyEdit(otherSide ? [page.id, otherSide.id] : [page.id], edit);
		if (!otherSide) {
			const added = await saving(() => addOtherSide(page.id));
			if (added) useRenderQueue.getState().add([added]);
		}
		return {};
	}

	await applyEdit([page.id], edit);
	if (!otherSide) return {};
	const before = (await db.projects.get(page.projectId))?.pageIds ?? [];
	await saving(() =>
		updateProject(page.projectId, { pageIds: before.filter((id) => id !== otherSide.id) }),
	);
	return { undoRemoval: () => updateProject(page.projectId, { pageIds: before }) };
}
