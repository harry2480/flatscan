export type ImagingFailure = 'memory' | 'broken' | 'unknown';

export class ImagingError extends Error {
	constructor(readonly reason: ImagingFailure) {
		super(`画像処理に失敗しました（${reason}）`);
		this.name = 'ImagingError';
	}
}
