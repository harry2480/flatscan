import type { PageRecord } from '@/storage/types';

/** ゆがみの直し方を変える。紙面の位置がずれるため、指を消した範囲は外す */
export function curveEdit(
	page: PageRecord,
	change: { curve?: number; autoCurve?: number },
): Pick<
	PageRecord,
	'correctionParameters' | 'repairMask' | 'repairedImageId' | 'repairState' | 'issues'
> {
	return {
		correctionParameters: { ...page.correctionParameters, ...change },
		repairMask: [],
		repairedImageId: null,
		repairState: page.repairState === 'kept' ? 'kept' : 'none',
		issues: page.issues.filter((issue) => issue.kind !== 'finger' && issue.kind !== 'curve'),
	};
}
