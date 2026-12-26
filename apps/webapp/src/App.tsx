import { type ReactNode, useEffect, useState } from 'react';
import { MissingScreen } from '@/components/parts/frame';
import { type Book, useBook, useIsDesktop } from '@/components/parts/hooks';
import { BackupScreen } from '@/components/screens/backup-screen';
import { CaptureScreen } from '@/components/screens/capture-screen';
import { CropScreen } from '@/components/screens/crop-screen';
import { ExportScreen } from '@/components/screens/export-screen';
import {
	FailureScreen,
	RecoverScreen,
	SaveFailureOverlay,
	UnsupportedBrowserScreen,
} from '@/components/screens/failure-screen';
import { FullScreen } from '@/components/screens/full-screen';
import { HomeScreen } from '@/components/screens/home-screen';
import { ImportScreen } from '@/components/screens/import-screen';
import { MaskScreen } from '@/components/screens/mask-screen';
import { PageScreen } from '@/components/screens/page-screen';
import { PagesScreen } from '@/components/screens/pages-screen';
import { ProgressScreen } from '@/components/screens/progress-screen';
import { ReorderScreen } from '@/components/screens/reorder-screen';
import { SearchScreen } from '@/components/screens/search-screen';
import { SettingsScreen } from '@/components/screens/settings-screen';
import { TextScreen } from '@/components/screens/text-screen';
import { ToneScreen } from '@/components/screens/tone-screen';
import { parseRoute, type Route, useHash } from '@/lib/router';
import { requestPersistence } from '@/storage/capacity';
import { collectGarbage } from '@/storage/library';
import { resumePending, type Unfinished } from '@/stores/processing';

type BookRoute = Extract<Route, { bookId: string }>;

function BookScreen({ route, book }: { route: BookRoute; book: Book }) {
	const desktop = useIsDesktop();
	switch (route.name) {
		case 'reorder':
			return <ReorderScreen book={book} />;
		case 'export':
			return <ExportScreen book={book} />;
		case 'book':
			return desktop && book.pages.length > 0 ? (
				<PageScreen book={book} page={book.pages[0]} />
			) : (
				<PagesScreen book={book} />
			);
	}
	const page = book.pages.find((p) => p.id === route.pageId);
	if (!page) return <MissingScreen title="ページが見つかりません" />;
	switch (route.name) {
		case 'page':
			return <PageScreen book={book} page={page} />;
		case 'crop':
			return <CropScreen key={page.id} page={page} />;
		case 'tone':
			return <ToneScreen key={page.id} book={book} page={page} />;
		case 'mask':
			return <MaskScreen key={page.id} page={page} />;
		case 'text':
			return <TextScreen key={page.id} book={book} page={page} />;
	}
}

function BookLoader({ route }: { route: BookRoute }) {
	const book = useBook(route.bookId);
	if (book === undefined) return null;
	if (book === null) return <MissingScreen title="本が見つかりません" />;
	return <BookScreen route={route} book={book} />;
}

function Screen({ route }: { route: Route }): ReactNode {
	switch (route.name) {
		case 'home':
			return <HomeScreen key={String(route.selecting)} {...route} />;
		case 'capture':
			return <CaptureScreen to={route.to} />;
		case 'import':
			return <ImportScreen to={route.to} />;
		case 'search':
			return <SearchScreen />;
		case 'settings':
			return <SettingsScreen />;
		case 'backup':
			return <BackupScreen />;
		case 'progress':
			return <ProgressScreen />;
		case 'full':
			return <FullScreen />;
		case 'failure':
			return <FailureScreen {...route} />;
		default:
			return <BookLoader key={route.bookId} route={route} />;
	}
}

/** 画像処理は Web Worker の中の Canvas と WebAssembly で行う */
const canProcessImages = () =>
	typeof Worker !== 'undefined' &&
	typeof OffscreenCanvas !== 'undefined' &&
	typeof WebAssembly !== 'undefined';

/** 空きを作るために開く画面。保存の失敗の表示で隠さない */
const FREE_UP_ROUTES: Route['name'][] = ['full', 'backup', 'home'];

export function App() {
	const hash = useHash();
	const route = parseRoute(hash);
	const [unsupported, setUnsupported] = useState(() => !canProcessImages());
	const [unfinished, setUnfinished] = useState<Unfinished | null>(null);

	useEffect(() => {
		void requestPersistence();
		// 掃除に失敗しても、アプリは使い続けられる
		void collectGarbage()
			.catch(() => undefined)
			.then(resumePending)
			.then(setUnfinished, () => undefined);
	}, []);

	useEffect(() => {
		window.scrollTo(0, 0);
	}, [hash]);

	if (unsupported) return <UnsupportedBrowserScreen onContinue={() => setUnsupported(false)} />;
	if (unfinished) return <RecoverScreen {...unfinished} onClose={() => setUnfinished(null)} />;
	return (
		<>
			<Screen route={route} />
			{!FREE_UP_ROUTES.includes(route.name) && <SaveFailureOverlay />}
		</>
	);
}
