import { useEffect, useRef, useState } from 'react';
import { BookTitle } from '@/components/parts/book-title';
import { Note, RangeRow } from '@/components/parts/controls';
import { type Book, useIsDesktop, useSettings } from '@/components/parts/hooks';
import { Icon, type IconName } from '@/components/parts/icon';
import { IssuePanel } from '@/components/parts/issue-panel';
import { Thumbnail } from '@/components/parts/page-image';
import { PageView } from '@/components/parts/page-view';
import { ServerCurveButton } from '@/components/parts/server-curve-button';
import { Toast } from '@/components/parts/toast';
import { Button } from '@/components/ui/button';
import { hrefTo, navigate, type PageView as Tool } from '@/lib/router';
import { cn } from '@/lib/utils';
import { needsCheck } from '@/storage/review';
import type { PageRecord } from '@/storage/types';
import { applyEdit } from '@/stores/processing';
import { useSelectedPages, useSelection } from '@/stores/selection';
import { curveEdit } from '@/stores/curve';
import { usesServer } from '@/stores/server-access';
import { useToast } from '@/stores/toast';

const TOOLS: { view: Tool | 'curve'; label: string; icon: IconName }[] = [
	{ view: 'crop', label: '切り抜き', icon: 'crop' },
	{ view: 'curve', label: 'ゆがみ', icon: 'wave' },
	{ view: 'tone', label: '色', icon: 'tone' },
	{ view: 'mask', label: '指を消す', icon: 'eraser' },
	{ view: 'text', label: '文字', icon: 'text' },
];

function CurvePanel({ page }: { page: PageRecord }) {
	const { curve, autoCurve } = page.correctionParameters;
	/** 動かしている間の値。保存し終えたら空に戻す */
	const [draft, setDraft] = useState<{ curve?: number; autoCurve?: number }>({});
	const showToast = useToast((state) => state.show);
	const server = usesServer(useSettings(), 'curve');
	const commit = () => {
		const { curve: manual = curve, autoCurve: auto = autoCurve } = draft;
		if (manual === curve && auto === autoCurve) return;
		void applyEdit([page.id], (p) => curveEdit(p, draft)).then(() => setDraft({}));
		if (page.repairMask.length > 0) {
			showToast('紙面の位置が変わるため、指を消した範囲を外しました');
		}
	};
	return (
		<div className="flex flex-none flex-col gap-1 rounded-[14px] bg-card p-3">
			<RangeRow
				label="自動の強さ"
				value={draft.autoCurve ?? autoCurve}
				onChange={(value) => setDraft({ ...draft, autoCurve: value })}
				onCommit={commit}
			/>
			<RangeRow
				label="手で微調整"
				value={draft.curve ?? curve}
				onChange={(value) => setDraft({ ...draft, curve: value })}
				onCommit={commit}
			/>
			<Note className="text-xs">
				自動は左端が補正なしです。微調整は行の上下の反りを直し、中央が補正なしです。
			</Note>
			{server && <ServerCurveButton page={page} />}
		</div>
	);
}

/** 左右キーで前後のページ、スペース長押しで元の画像 */
function useEditorKeys(book: Book, index: number, setHeld: (held: boolean) => void) {
	useEffect(() => {
		const isTyping = (target: EventTarget | null) =>
			target instanceof HTMLElement && Boolean(target.closest('input, textarea, select'));
		const isPressable = (target: EventTarget | null) =>
			target instanceof HTMLElement && Boolean(target.closest('button, a'));
		const down = (event: KeyboardEvent) => {
			if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
			const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
			const next = step && book.pages[index + step];
			if (next) navigate(hrefTo.page(book.project.id, next.id), { replace: true });
			if (event.key === ' ' && !isPressable(event.target)) {
				event.preventDefault();
				setHeld(true);
			}
		};
		const up = (event: KeyboardEvent) => event.key === ' ' && setHeld(false);
		const blur = () => setHeld(false);
		window.addEventListener('keydown', down);
		window.addEventListener('keyup', up);
		window.addEventListener('blur', blur);
		return () => {
			window.removeEventListener('keydown', down);
			window.removeEventListener('keyup', up);
			window.removeEventListener('blur', blur);
		};
	}, [book, index, setHeld]);
}

function ThumbnailNav({ book, page }: { book: Book; page: PageRecord }) {
	const current = useRef<HTMLAnchorElement>(null);
	const toggle = useSelection((state) => state.toggle);
	const picked = useSelectedPages(book.project.id, book.project.pageIds);
	useEffect(() => {
		current.current?.scrollIntoView?.({ block: 'nearest' });
	}, [page.id]);
	return (
		<nav
			aria-label="ページ"
			className="flex w-[150px] flex-none flex-col gap-3 overflow-auto border-r bg-card p-3"
		>
			{book.pages.map((p, i) => {
				const on = picked.includes(p.id);
				return (
					<a
						key={p.id}
						ref={p.id === page.id ? current : undefined}
						href={hrefTo.page(book.project.id, p.id)}
						aria-label={`${i + 1}ページ${on ? '（選択中）' : ''}`}
						aria-current={p.id === page.id ? 'page' : undefined}
						onClick={(event) => {
							if (!event.metaKey && !event.ctrlKey) return;
							event.preventDefault();
							toggle(book.project.id, p.id);
						}}
						className="flex flex-none items-start gap-1.5"
					>
						<span className="w-[18px] text-xs text-muted-foreground">{i + 1}</span>
						<Thumbnail
							imageId={p.thumbnailId ?? p.originalImageId}
							className={cn(
								'h-[128px] w-[84px] border',
								p.id === page.id && 'border-2 border-foreground',
								on && 'outline-3 outline-primary',
							)}
						/>
						{needsCheck(p) && (
							<span
								role="img"
								aria-label="要確認"
								className="size-2.5 flex-none rounded-full bg-attention"
							/>
						)}
					</a>
				);
			})}
		</nav>
	);
}

export function PageScreen({ book, page }: { book: Book; page: PageRecord }) {
	const desktop = useIsDesktop();
	const { project, pages } = book;
	const index = pages.findIndex((p) => p.id === page.id);
	const [curveOpen, setCurveOpen] = useState(false);
	const [toggled, setToggled] = useState(false);
	const [held, setHeld] = useState(false);
	useEditorKeys(book, index, setHeld);

	const original = toggled || held;
	const compare = original ? '補正後を見る' : '元の画像を見る';
	const panel = curveOpen ? (
		<CurvePanel key={page.id} page={page} />
	) : (
		<IssuePanel key={page.id} book={book} page={page} />
	);
	const toolProps = (view: Tool | 'curve') =>
		view === 'curve'
			? { onClick: () => setCurveOpen(!curveOpen), 'aria-pressed': curveOpen }
			: { href: hrefTo.page(project.id, page.id, view) };

	if (desktop) {
		const checkCount = pages.filter(needsCheck).length;
		const bookLink = 'flex min-h-9 items-center px-3 text-sm text-primary hover:underline';
		return (
			<div className="flex h-full flex-col">
				<header className="flex flex-none items-center gap-3 border-b bg-card px-4 py-2.5">
					<Button asChild variant="ghost">
						<a href={hrefTo.home(project.folderId)} aria-label="本棚へ戻る">
							‹ 戻る
						</a>
					</Button>
					<h1 className="sr-only">{project.name}</h1>
					<BookTitle project={project} className="text-base" />
					{checkCount > 0 && (
						<span className="text-[13px] font-bold text-warning">
							確認が必要 {checkCount}ページ
						</span>
					)}
					<Button asChild variant="outline">
						<a href={hrefTo.import({ bookId: project.id })}>画像を追加</a>
					</Button>
					<Button asChild>
						<a href={hrefTo.export(project.id)}>
							<Icon name="file" />
							PDFにする
						</a>
					</Button>
				</header>
				<div className="flex min-h-0 flex-1">
					<ThumbnailNav book={book} page={page} />
					<main className="flex min-w-0 flex-1 flex-col items-center gap-3 bg-canvas p-5">
						<div className="min-h-0 w-full flex-1">
							<PageView page={page} original={original} />
						</div>
						<Button variant="outline" onClick={() => setToggled(!toggled)}>
							{compare}
						</Button>
					</main>
					<aside className="flex w-[300px] flex-none flex-col gap-4 overflow-auto border-l bg-card p-4">
						{panel}
						<div className="flex flex-none flex-col gap-0.5 rounded-[14px] bg-secondary p-1">
							{TOOLS.map(({ view, label, icon }) => {
								const { href, ...props } = { href: undefined, ...toolProps(view) };
								const Tag = href ? 'a' : 'button';
								return (
									<Tag
										key={view}
										href={href}
										{...props}
										className={cn(
											'flex min-h-11 items-center gap-2.5 rounded-[10px] px-2.5 text-sm hover:bg-card/60',
											view === 'curve' && curveOpen && 'bg-card',
										)}
									>
										<Icon name={icon} className="size-5" />
										{label}
									</Tag>
								);
							})}
						</div>
						<nav aria-label="本の操作" className="flex">
							<a href={hrefTo.home()} className={bookLink}>
								本棚
							</a>
							<a href={hrefTo.reorder(project.id)} className={bookLink}>
								並べ替え
							</a>
							<a href={hrefTo.export(project.id)} className={bookLink}>
								出力
							</a>
						</nav>
						<div className="mt-auto text-xs leading-[1.8] text-muted-foreground">
							左右キー：前後のページ
							<br />
							スペース長押し：元の画像
							<br />
							Ctrl（⌘）＋クリック：ページを選ぶ
						</div>
						<Toast />
					</aside>
				</div>
			</div>
		);
	}

	return (
		<div className="flex h-full flex-col">
			<header className="flex flex-none items-center justify-between p-3">
				<Button asChild variant="ghost">
					<a href={hrefTo.book(project.id)} aria-label="一覧へ戻る">
						‹ 戻る
					</a>
				</Button>
				<h1 className="text-[15px] font-bold">
					{index + 1} / {pages.length}
				</h1>
				<Button variant="ghost" className="text-[13px]" onClick={() => setToggled(!toggled)}>
					{compare}
				</Button>
			</header>
			<main className="min-h-0 flex-1 bg-canvas p-4">
				<PageView page={page} original={original} />
			</main>
			<div className="flex-none px-3 py-2.5">{panel}</div>
			<Toast />
			<div className="mx-3 mb-4 grid flex-none grid-cols-5 rounded-[14px] bg-secondary px-[3px]">
				{TOOLS.map(({ view, label, icon }) => {
					const { href, ...props } = { href: undefined, ...toolProps(view) };
					const Tag = href ? 'a' : 'button';
					return (
						<Tag
							key={view}
							href={href}
							{...props}
							className={cn(
								'my-[3px] flex min-h-14 flex-col items-center justify-center gap-1 rounded-[10px] text-[11px]',
								view === 'curve' && curveOpen && 'bg-card',
							)}
						>
							<Icon name={icon} />
							{label}
						</Tag>
					);
				})}
			</div>
		</div>
	);
}
