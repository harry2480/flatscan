import { create } from 'zustand';
import { isQuotaError } from '@/storage/capacity';

interface SaveFailureState {
	failure: { retry: () => void; full: boolean } | null;
	close: () => void;
}

/** 保存に失敗したときに、画面全体で知らせるための状態 */
export const useSaveFailure = create<SaveFailureState>((set) => ({
	failure: null,
	close: () => set({ failure: null }),
}));

/** 保存を実行し、失敗したら利用者に知らせて再試行できるようにする */
export async function saving<T>(save: () => Promise<T>): Promise<T | undefined> {
	try {
		return await save();
	} catch (error) {
		reportSaveFailure(error, () => void saving(save));
		return undefined;
	}
}

export function reportSaveFailure(error: unknown, retry: () => void): void {
	useSaveFailure.setState({
		failure: {
			full: isQuotaError(error),
			retry: () => {
				useSaveFailure.setState({ failure: null });
				retry();
			},
		},
	});
}
