import type { PageRecord } from './types';

/**
 * 保存データ 1 件を、今の形式に直す。端末内のデータと、古いバックアップの両方に使う。
 * 補正結果が変わらないよう、後から加わった自動補正は切った状態にする。
 */
export function migrateRecord(record: { schemaVersion: number }): void {
	if (record.schemaVersion < 2) {
		if ('correctionParameters' in record) {
			const page = record as PageRecord;
			page.correctionParameters = { ...page.correctionParameters, autoCurve: 0, autoTone: false };
			page.curveGrid = null;
			page.repairedImageId = null;
		}
		record.schemaVersion = 2;
	}
}
