import { useEffect, useState } from 'react';
import { getImagingEngine } from '@/imaging/engine';
import type { CorrectionParameters, MaskDot } from '@/imaging/types';
import { getImage } from '@/storage/pages';
import type { PageRecord } from '@/storage/types';
import { getRepairedImage, renderRequest } from '@/stores/processing';
import { useBlobUrl } from './hooks';

const PREVIEW = { maxSide: 1000, quality: 0.85 };
const DEBOUNCE_MS = 120;

export interface PreviewChanges {
	correctionParameters?: CorrectionParameters;
	repairMask?: MaskDot[];
	/** 別の処理で修復した画像 */
	repaired?: Blob | null;
}

/** 保存する前の補正結果を、小さい画像で見せる */
export function usePreview(page: PageRecord, changes: PreviewChanges | null) {
	const [state, setState] = useState<{ blob?: Blob; failed: boolean }>({ failed: false });
	useEffect(() => {
		if (!changes || !page.cropParameters) return;
		let active = true;
		const timer = setTimeout(async () => {
			try {
				const original = await getImage(page.originalImageId);
				if (!active || !original) return;
				const { repaired = await getRepairedImage(page), ...edited } = changes;
				const result = await getImagingEngine().render(
					original,
					renderRequest({ ...page, ...edited }, PREVIEW, repaired),
				);
				if (active) setState({ blob: result.image, failed: false });
			} catch {
				if (active) setState({ failed: true });
			}
		}, DEBOUNCE_MS);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, [page, changes]);
	return { url: useBlobUrl(changes ? state.blob : null), failed: state.failed };
}
