import { maskBounds } from '@/imaging/geometry';
import type { PageRecord } from '@/storage/types';

/** 修復した範囲を囲む点線の位置（回転後の画像に対する割合） */
export function repairBounds(page: PageRecord) {
	if (page.repairMask.length === 0 || !page.width) return null;
	const sideways = page.correctionParameters.rotation % 180 !== 0;
	const aspect = sideways ? page.height / page.width : page.width / page.height;
	const { left, top, right, bottom } = maskBounds(page.repairMask, aspect);
	switch (page.correctionParameters.rotation) {
		case 90:
			return { left: 1 - bottom, top: left, right: 1 - top, bottom: right };
		case 180:
			return { left: 1 - right, top: 1 - bottom, right: 1 - left, bottom: 1 - top };
		case 270:
			return { left: top, top: 1 - right, right: bottom, bottom: 1 - left };
		default:
			return { left, top, right, bottom };
	}
}
