import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { db } from '@/storage/db';
import { getImage, getPages } from '@/storage/pages';
import { getSettings } from '@/storage/settings';
import { DEFAULT_SETTINGS } from '@/storage/types';

const DESKTOP = '(min-width: 1024px)';

const subscribeDesktop = (notify: () => void) => {
	const media = window.matchMedia(DESKTOP);
	media.addEventListener('change', notify);
	return () => media.removeEventListener('change', notify);
};

export function useIsDesktop(): boolean {
	return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP).matches);
}

/** Blob を表示用の URL にする。次の画像が届くまで前の画像を出し続ける */
export function useBlobUrl(blob: Blob | null | undefined): string | undefined {
	const [url, setUrl] = useState<string>();
	useEffect(() => {
		if (!blob) return;
		const created = URL.createObjectURL(blob);
		// eslint-disable-next-line react-hooks/set-state-in-effect -- URL の作成と破棄を対にする
		setUrl(created);
		return () => URL.revokeObjectURL(created);
	}, [blob]);
	return blob ? url : undefined;
}

export function useImageUrl(imageId: string | null | undefined): string | undefined {
	const [blob, setBlob] = useState<Blob>();
	useEffect(() => {
		if (!imageId) return;
		let active = true;
		void getImage(imageId).then((loaded) => active && setBlob(loaded));
		return () => {
			active = false;
		};
	}, [imageId]);
	return useBlobUrl(imageId ? blob : null);
}

/** 本と、その順に並んだページ。読み込み中は undefined、見つからなければ null */
export function useBook(bookId: string) {
	return useLiveQuery(
		async () => {
			const project = await db.projects.get(bookId);
			if (!project || project.deletedAt !== null) return null;
			return { project, pages: await getPages(project.pageIds) };
		},
		[bookId],
		undefined,
	);
}

export type Book = NonNullable<ReturnType<typeof useBook>>;

export function useSettings() {
	return useLiveQuery(getSettings, [], DEFAULT_SETTINGS);
}

interface History<T> {
	past: T[];
	present: T;
	future: T[];
}

/** 元に戻す・やり直す。同じ mergeKey の変更が続く間は 1 回分にまとめる */
export function useHistory<T>(initial: T) {
	const [history, setHistory] = useState<History<T>>({ past: [], present: initial, future: [] });
	const lastKey = useRef<string | null>(null);

	const set = useCallback((next: T, mergeKey: string | null = null) => {
		const merge = mergeKey !== null && lastKey.current === mergeKey;
		lastKey.current = mergeKey;
		setHistory(({ past, present }) => ({
			past: merge ? past : [...past, present],
			present: next,
			future: [],
		}));
	}, []);
	const seal = useCallback(() => {
		lastKey.current = null;
	}, []);
	const undo = () => {
		seal();
		const { past, present, future } = history;
		if (past.length === 0) return undefined;
		const previous = past[past.length - 1];
		setHistory({ past: past.slice(0, -1), present: previous, future: [present, ...future] });
		return previous;
	};
	const redo = () => {
		seal();
		const { past, present, future } = history;
		if (future.length === 0) return undefined;
		setHistory({ past: [...past, present], present: future[0], future: future.slice(1) });
		return future[0];
	};
	return {
		value: history.present,
		set,
		seal,
		undo,
		redo,
		canUndo: history.past.length > 0,
		canRedo: history.future.length > 0,
	};
}
