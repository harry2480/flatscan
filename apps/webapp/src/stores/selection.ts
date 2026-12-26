import { create } from 'zustand';

interface SelectionState {
	bookId: string | null;
	pageIds: string[];
	toggle: (bookId: string, pageId: string) => void;
	clear: () => void;
}

/** ページ一覧で選んだページ。色の調整と出力でも使う */
export const useSelection = create<SelectionState>((set) => ({
	bookId: null,
	pageIds: [],
	toggle: (bookId, pageId) =>
		set((state) => {
			const current = state.bookId === bookId ? state.pageIds : [];
			return {
				bookId,
				pageIds: current.includes(pageId)
					? current.filter((id) => id !== pageId)
					: [...current, pageId],
			};
		}),
	clear: () => set({ bookId: null, pageIds: [] }),
}));

const NONE: string[] = [];

/** 選んだページを本の順に並べて返す */
export function useSelectedPages(bookId: string, order: string[]): string[] {
	const picked = useSelection((state) => (state.bookId === bookId ? state.pageIds : NONE));
	return order.filter((id) => picked.includes(id));
}
