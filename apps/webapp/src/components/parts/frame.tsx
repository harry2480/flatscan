import { useLiveQuery } from 'dexie-react-hooks';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { hrefTo } from '@/lib/router';
import { cn } from '@/lib/utils';
import { db } from '@/storage/db';
import { useIsDesktop } from './hooks';
import { Toast } from './toast';

type NavKey =
	| 'home'
	| 'search'
	| 'reorder'
	| 'crop'
	| 'tone'
	| 'mask'
	| 'text'
	| 'export'
	| 'backup'
	| 'settings';

interface FrameProps {
	title: string;
	back: { href: string; label: string };
	/** PC の左の一覧で選択中にする項目 */
	active: NavKey;
	bookId?: string;
	pageId?: string;
}

function SideNav({ active, bookId, pageId, back }: Omit<FrameProps, 'title'>) {
	const firstPage = useLiveQuery(
		async () => (bookId ? (await db.projects.get(bookId))?.pageIds[0] : undefined),
		[bookId],
	);
	const page = pageId ?? firstPage;
	const pageLink = (view: 'crop' | 'tone' | 'mask' | 'text') =>
		bookId && page ? hrefTo.page(bookId, page, view) : null;
	const items: [NavKey, string, string | null][] = [
		['home', '本棚', hrefTo.home()],
		['search', '本の中を検索', hrefTo.plain('search')],
		['reorder', '並べ替え', bookId ? hrefTo.reorder(bookId) : null],
		['crop', '切り抜き', pageLink('crop')],
		['tone', '色の調整', pageLink('tone')],
		['mask', '指を消す', pageLink('mask')],
		['text', '文字', pageLink('text')],
		['export', '出力', bookId ? hrefTo.export(bookId) : null],
		['backup', 'バックアップ', hrefTo.plain('backup')],
		['settings', '設定', hrefTo.plain('settings')],
	];
	return (
		<nav
			aria-label="画面"
			className="flex w-[200px] flex-none flex-col gap-0.5 overflow-auto bg-sidebar px-3 py-4"
		>
			{bookId && (
				<Button asChild variant="ghost" className="justify-start">
					<a href={back.href}>{back.label}</a>
				</Button>
			)}
			{items.map(
				([key, label, href]) =>
					href && (
						<a
							key={key}
							href={href}
							aria-current={key === active ? 'page' : undefined}
							className={cn(
								'flex min-h-10 items-center rounded-[10px] px-3 text-sm',
								key === active ? 'bg-sidebar-accent font-bold' : 'hover:bg-card/60',
							)}
						>
							{label}
						</a>
					),
			)}
		</nav>
	);
}

function MobileHeader({ title, back }: Pick<FrameProps, 'title' | 'back'>) {
	return (
		<header className="flex-none px-5 pt-2 pb-2.5">
			<div className="flex min-h-11 items-center">
				<Button asChild variant="ghost" className="px-0">
					<a href={back.href}>{back.label}</a>
				</Button>
			</div>
			<h1 className="text-[28px] leading-normal font-bold">{title}</h1>
		</header>
	);
}

/** 縦に読む画面。PC では左に画面の一覧を出す */
export function ListFrame({ children, ...props }: FrameProps & { children: ReactNode }) {
	const desktop = useIsDesktop();
	if (desktop) {
		return (
			<div className="flex h-full">
				<SideNav {...props} />
				<main className="flex min-w-0 flex-1 flex-col">
					<div className="flex min-h-0 flex-1 flex-col items-center overflow-auto">
						<div className="flex w-[640px] max-w-full flex-col gap-3 px-4 py-5">
							<h1 className="text-[28px] leading-normal font-bold">{props.title}</h1>
							{children}
						</div>
					</div>
					<Toast className="mx-auto w-[640px] max-w-full" />
				</main>
			</div>
		);
	}
	return (
		<div className="flex h-full flex-col">
			<MobileHeader {...props} />
			<main className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 pb-5">{children}</main>
			<Toast />
		</div>
	);
}

/** ページ画像を見ながら操作する画面 */
export function ToolFrame({
	canvas,
	children,
	...props
}: FrameProps & { canvas: ReactNode; children: ReactNode }) {
	const desktop = useIsDesktop();
	if (desktop) {
		return (
			<div className="flex h-full">
				<SideNav {...props} />
				<main className="min-w-0 flex-1 bg-canvas p-6">{canvas}</main>
				<aside className="flex w-[360px] flex-none flex-col">
					<div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 py-5">
						<h1 className="text-[22px] leading-normal font-bold">{props.title}</h1>
						{children}
					</div>
					<Toast />
				</aside>
			</div>
		);
	}
	return (
		<div className="flex h-full flex-col">
			<MobileHeader {...props} />
			<main className="flex min-h-0 flex-1 flex-col">
				<div className="h-[52%] flex-none bg-canvas p-5">{canvas}</div>
				<div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto px-4 pt-3 pb-5">
					{children}
				</div>
			</main>
			<Toast />
		</div>
	);
}

/** 本やページが見つからないとき */
export function MissingScreen({ title }: { title: string }) {
	return (
		<main className="flex h-full flex-col items-center justify-center gap-4 p-7">
			<h1 className="text-[22px] font-bold">{title}</h1>
			<p className="text-[15px] text-muted-foreground">
				削除されたか、別のブラウザに保存されています。
			</p>
			<Button asChild size="lg">
				<a href={hrefTo.home()}>本棚へ戻る</a>
			</Button>
		</main>
	);
}
