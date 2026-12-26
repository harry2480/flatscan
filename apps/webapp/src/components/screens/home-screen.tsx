import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { BottomSheet, SearchField } from '@/components/parts/controls';
import { useIsDesktop } from '@/components/parts/hooks';
import { Icon } from '@/components/parts/icon';
import { Toast } from '@/components/parts/toast';
import { Button } from '@/components/ui/button';
import { downloadBlob } from '@/lib/download';
import { dateStamp } from '@/lib/format';
import { hrefTo, navigate } from '@/lib/router';
import { cn } from '@/lib/utils';
import { createBackup } from '@/storage/backup';
import { db } from '@/storage/db';
import {
	createFolder,
	deleteFolder,
	deleteProjects,
	duplicateProjects,
	listProjects,
	moveProjects,
	purgeDeletedProjects,
	renameFolder,
	restoreFolders,
	restoreProjects,
} from '@/storage/library';
import { needsCheck } from '@/storage/review';
import type { Folder } from '@/storage/types';
import { saving } from '@/stores/save-failure';
import { useToast } from '@/stores/toast';

interface Book {
	id: string;
	name: string;
	folderId: string | null;
	createdAt: number;
	pageCount: number;
	checkCount: number;
}

async function loadLibrary(): Promise<{ folders: Folder[]; books: Book[] }> {
	const [folders, projects, pages] = await Promise.all([
		db.folders.orderBy('name').toArray(),
		listProjects(),
		db.pages.toArray(),
	]);
	const flagged = new Set(pages.filter(needsCheck).map((p) => p.id));
	return {
		folders,
		books: projects.map((p) => ({
			id: p.id,
			name: p.name,
			folderId: p.folderId,
			createdAt: p.createdAt,
			pageCount: p.pageIds.length,
			checkCount: p.pageIds.filter((id) => flagged.has(id)).length,
		})),
	};
}

function BookCover({ book, picked }: { book: Book; picked: boolean }) {
	return (
		<>
			<div
				className={cn(
					'relative flex h-[136px] w-full flex-col gap-2 overflow-hidden rounded-md border bg-cover px-2.5 py-3 lg:h-[190px]',
					picked && 'border-[3px] border-primary',
				)}
			>
				<div className="font-serif text-xs leading-normal font-bold break-words lg:text-sm">
					{book.name}
				</div>
				<div className="h-px flex-none bg-foreground" />
				{picked && (
					<div
						aria-hidden="true"
						className="absolute right-1.5 bottom-1.5 size-6 rounded-full bg-primary text-center text-sm leading-6 text-white"
					>
						✓
					</div>
				)}
			</div>
			<span className="text-xs text-muted-foreground">{book.pageCount}ページ</span>
			{book.checkCount > 0 && (
				<span className="self-start rounded-full bg-warning-bg px-2 py-0.5 text-[11px] font-bold text-warning">
					要確認 {book.checkCount}
				</span>
			)}
		</>
	);
}

type SheetKind = 'new' | 'rename' | 'move' | null;

function FolderNameSheet({
	title,
	action,
	initial,
	others,
	onSubmit,
	onClose,
}: {
	title: string;
	action: string;
	initial: string;
	others: string[];
	onSubmit: (name: string) => Promise<unknown>;
	onClose: () => void;
}) {
	const [name, setName] = useState(initial);
	const trimmed = name.trim();
	const duplicated = others.includes(trimmed);
	return (
		<BottomSheet title={title} onClose={onClose}>
			<form
				className="flex flex-col gap-2.5"
				onSubmit={(event) => {
					event.preventDefault();
					if (!trimmed || duplicated) return;
					void saving(() => onSubmit(trimmed));
					onClose();
				}}
			>
				<input
					type="text"
					aria-label="フォルダ名"
					placeholder="フォルダ名"
					value={name}
					onChange={(event) => setName(event.target.value)}
					className="h-12 rounded-[14px] border px-3 text-base"
				/>
				{duplicated && (
					<div role="alert" className="text-[13px] text-destructive">
						同じ名前のフォルダがあります
					</div>
				)}
				<Button type="submit" size="lg" disabled={!trimmed || duplicated}>
					{action}
				</Button>
			</form>
		</BottomSheet>
	);
}

export function HomeScreen({
	folderId,
	selecting: startSelecting,
}: {
	folderId: string | null;
	selecting: boolean;
}) {
	const desktop = useIsDesktop();
	const library = useLiveQuery(loadLibrary);
	const showToast = useToast((state) => state.show);
	const [query, setQuery] = useState('');
	const [sort, setSort] = useState<'new' | 'name'>('new');
	const [selecting, setSelecting] = useState(startSelecting);
	const [picked, setPicked] = useState<string[]>([]);
	const [sheet, setSheet] = useState<SheetKind>(null);

	const folder = library?.folders.find((f) => f.id === folderId);
	const missingFolder = Boolean(library && folderId && !folder);
	useEffect(() => {
		if (missingFolder) navigate(hrefTo.home(), { replace: true });
	}, [missingFolder]);

	if (!library) return null;
	const { folders, books } = library;
	const search = query.trim().toLowerCase();
	const shown = books
		.filter((b) =>
			search ? b.name.toLowerCase().includes(search) : b.folderId === (folder?.id ?? null),
		)
		.sort((a, b) =>
			sort === 'new' ? b.createdAt - a.createdAt : a.name.localeCompare(b.name, 'ja'),
		);

	const finish = () => {
		setSelecting(false);
		setPicked([]);
		setSheet(null);
	};
	const move = async (target: Folder | null) => {
		const before = await saving(() => moveProjects(picked, target?.id ?? null));
		if (before) {
			showToast(`${picked.length}冊を「${target?.name ?? '本棚'}」へ移しました`, {
				undo: () => restoreFolders(before),
			});
		}
		finish();
	};
	const duplicate = async () => {
		const created = await saving(() => duplicateProjects(picked));
		if (created) {
			showToast(`${created.length}冊を複製しました`, {
				undo: () => deleteProjects(created).then(purgeDeletedProjects),
			});
		}
		finish();
	};
	const exportBooks = async () => {
		try {
			downloadBlob(await createBackup(picked), `flatscan-books-${dateStamp()}.flatscan`);
			showToast(`${picked.length}冊を書き出しました。設定の「バックアップと復元」で戻せます`);
			finish();
		} catch {
			showToast('書き出せませんでした。本のデータはそのまま残っています');
		}
	};
	const remove = async () => {
		const ids = picked;
		await saving(async () => {
			await deleteProjects(ids);
			showToast(`${ids.length}冊を削除しました`, {
				undo: () => restoreProjects(ids),
				onExpire: () => void purgeDeletedProjects(),
			});
		});
		finish();
	};
	const removeFolder = async () => {
		if (!folder) return;
		await saving(async () => {
			const undo = await deleteFolder(folder.id);
			navigate(hrefTo.home(), { replace: true });
			showToast('フォルダを削除しました。中の本は本棚に戻しました', { undo });
		});
	};

	const title = folder?.name ?? '本棚';
	const sortButton = (
		<Button
			variant="ghost"
			size={desktop ? 'default' : 'xs'}
			onClick={() => setSort(sort === 'new' ? 'name' : 'new')}
		>
			{sort === 'new' ? '新しい順' : '名前順'}
		</Button>
	);
	const selectButton = (
		<Button
			variant={desktop ? 'outline' : 'ghost'}
			onClick={() => (selecting ? finish() : setSelecting(true))}
		>
			{selecting ? '完了' : '選択'}
		</Button>
	);
	const folderActions = folder && (
		<div className="flex justify-end gap-1">
			<Button variant="ghost" className="text-[13px]" onClick={() => setSheet('rename')}>
				名前を変える
			</Button>
			<Button
				variant="ghost"
				className="text-[13px] text-destructive"
				onClick={() => void removeFolder()}
			>
				フォルダを削除
			</Button>
		</div>
	);
	const searchField = (
		<SearchField label="本を検索" placeholder="本を検索" value={query} onChange={setQuery} />
	);
	const countIn = (id: string) => books.filter((b) => b.folderId === id).length;

	const grid = (
		<>
			<div className="grid grid-cols-3 gap-x-2.5 gap-y-3.5 sm:grid-cols-5 lg:grid-cols-6 lg:gap-x-4 lg:gap-y-5">
				{shown.map((book) => {
					const on = picked.includes(book.id);
					const className = 'flex min-w-0 flex-col gap-1 text-left';
					return selecting ? (
						<button
							key={book.id}
							type="button"
							aria-pressed={on}
							className={className}
							onClick={() =>
								setPicked(on ? picked.filter((id) => id !== book.id) : [...picked, book.id])
							}
						>
							<BookCover book={book} picked={on} />
						</button>
					) : (
						<a key={book.id} href={hrefTo.book(book.id)} className={className}>
							<BookCover book={book} picked={false} />
						</a>
					);
				})}
			</div>
			{shown.length === 0 && (
				<p className="text-sm leading-[1.8] text-muted-foreground">
					{search
						? '名前が合う本はありません。'
						: folder
							? '本がありません。撮影するか、選択して移動してください。'
							: 'フォルダの外に本はありません。撮影するか、写真を読み込んでください。'}
				</p>
			)}
		</>
	);

	const none = picked.length === 0;
	const selectionActions = (
		<>
			<Button disabled={none} onClick={() => setSheet('move')}>
				移動
			</Button>
			<Button variant="outline" disabled={none} onClick={() => void duplicate()}>
				複製
			</Button>
			<Button variant="outline" disabled={none} onClick={() => void exportBooks()}>
				書き出し
			</Button>
			<Button variant="destructive" disabled={none} onClick={() => void remove()}>
				削除
			</Button>
		</>
	);

	const sheets = (
		<>
			{sheet === 'new' && (
				<FolderNameSheet
					title="新しいフォルダ"
					action="作成する"
					initial=""
					others={folders.map((f) => f.name)}
					onSubmit={createFolder}
					onClose={() => setSheet(null)}
				/>
			)}
			{sheet === 'rename' && folder && (
				<FolderNameSheet
					title="フォルダ名を変える"
					action="変更する"
					initial={folder.name}
					others={folders.filter((f) => f.id !== folder.id).map((f) => f.name)}
					onSubmit={(name) => renameFolder(folder.id, name)}
					onClose={() => setSheet(null)}
				/>
			)}
			{sheet === 'move' && (
				<BottomSheet title="移動先を選ぶ" onClose={() => setSheet(null)}>
					{folder && (
						<Button variant="outline" className="min-h-12" onClick={() => void move(null)}>
							本棚（フォルダの外）
						</Button>
					)}
					{folders
						.filter((f) => f.id !== folder?.id)
						.map((f) => (
							<Button
								key={f.id}
								variant="outline"
								className="min-h-12"
								onClick={() => void move(f)}
							>
								{f.name}
							</Button>
						))}
					{!folder && folders.length === 0 && (
						<p className="text-sm text-muted-foreground">
							フォルダがありません。先に「＋ 新しいフォルダ」で作ってください。
						</p>
					)}
				</BottomSheet>
			)}
		</>
	);

	const destination = { folderId: folder?.id };

	if (desktop) {
		const link = 'flex min-h-11 items-center rounded-[10px] px-3 text-sm hover:bg-card/60';
		return (
			<div className="flex h-full">
				<nav
					aria-label="フォルダ"
					className="flex w-[230px] flex-none flex-col gap-1 overflow-auto bg-sidebar px-3 py-4"
				>
					<Button asChild variant="ghost" className="justify-start font-bold text-foreground">
						<a href={hrefTo.home()} aria-current={folder ? undefined : 'page'}>
							本棚
						</a>
					</Button>
					{folders.map((f) => (
						<a
							key={f.id}
							href={hrefTo.home(f.id)}
							aria-current={f.id === folder?.id ? 'page' : undefined}
							onClick={finish}
							className={cn(
								'flex min-h-11 flex-none items-center gap-2.5 rounded-[10px] bg-card px-3 text-sm',
								f.id === folder?.id && 'font-bold',
							)}
						>
							<Icon name="folder" className="size-6 text-primary" />
							<span className="min-w-0 flex-1 truncate">{f.name}</span>
							<span className="font-normal text-muted-foreground">{countIn(f.id)}冊</span>
						</a>
					))}
					<Button variant="ghost" className="justify-start" onClick={() => setSheet('new')}>
						＋ 新しいフォルダ
					</Button>
					<a href={hrefTo.plain('search')} className={cn(link, 'mt-auto')}>
						本の中を検索
					</a>
					<a href={hrefTo.plain('backup')} className={link}>
						バックアップ
					</a>
					<a href={hrefTo.plain('settings')} className={link}>
						設定
					</a>
				</nav>
				<main className="flex min-w-0 flex-1 flex-col gap-4 px-6 py-5">
					<div className="flex items-center gap-3">
						<h1 className="min-w-0 flex-1 truncate text-[28px] leading-normal font-bold">
							{title}
						</h1>
						{sortButton}
						{selectButton}
						<Button asChild>
							<a href={hrefTo.import(destination)}>画像を読み込む</a>
						</Button>
					</div>
					{searchField}
					{folderActions}
					<div className="min-h-0 flex-1 overflow-auto">{grid}</div>
					{selecting && (
						<div className="flex items-center gap-2">
							<span className="flex-1 text-sm">{picked.length}冊を選択中</span>
							{selectionActions}
						</div>
					)}
					<Toast />
				</main>
				{sheets}
			</div>
		);
	}

	return (
		<div className="flex h-full flex-col">
			<header className="flex flex-none flex-col gap-1 px-5 pt-2 pb-2.5">
				<div className="flex min-h-11 items-center justify-between">
					<div>
						{folder && (
							<Button asChild variant="ghost" className="px-0">
								<a href={hrefTo.home()}>‹ 本棚</a>
							</Button>
						)}
					</div>
					<div className="flex">
						<Button asChild variant="ghost">
							<a href={hrefTo.import(destination)}>読み込み</a>
						</Button>
						{selectButton}
					</div>
				</div>
				<h1 className="truncate text-[28px] leading-normal font-bold">{title}</h1>
			</header>
			<main className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 pb-3">
				{searchField}
				<Button asChild variant="ghost" size="xs" className="flex-none justify-start px-0">
					<a href={hrefTo.plain('search')}>本に書かれた言葉で探す</a>
				</Button>
				{folderActions}
				{!folder && !search && (
					<div className="flex-none rounded-[14px] bg-card px-3.5">
						{folders.map((f) => (
							<a
								key={f.id}
								href={hrefTo.home(f.id)}
								onClick={finish}
								className="flex min-h-[52px] items-center gap-3 border-b text-[15px]"
							>
								<Icon name="folder" className="size-6 text-primary" />
								<span className="min-w-0 flex-1 truncate font-bold">{f.name}</span>
								<span className="text-[13px] text-muted-foreground">{countIn(f.id)}冊</span>
								<Icon name="chevron" className="size-4" />
							</a>
						))}
						<Button
							variant="ghost"
							className="w-full justify-start px-0 font-bold"
							onClick={() => setSheet('new')}
						>
							＋ 新しいフォルダ
						</Button>
					</div>
				)}
				<div className="flex flex-none justify-end">{sortButton}</div>
				{grid}
			</main>
			<Toast />
			{selecting ? (
				<div className="flex flex-none flex-col gap-2 border-t bg-card px-4 pt-2.5 pb-5">
					<div className="text-center text-[13px] text-muted-foreground">
						{picked.length}冊を選択中
					</div>
					<div className="grid grid-cols-2 gap-2">{selectionActions}</div>
				</div>
			) : (
				<nav
					aria-label="メニュー"
					className="grid flex-none grid-cols-[1fr_1.4fr_1fr] items-center justify-items-center border-t bg-card px-4 pt-2.5 pb-5"
				>
					<Button asChild variant="ghost" className="font-bold">
						<a href={hrefTo.home()} aria-current={folder ? undefined : 'page'}>
							本棚
						</a>
					</Button>
					<Button asChild size="lg" className="w-[124px]">
						<a href={hrefTo.capture(destination)}>撮影</a>
					</Button>
					<Button asChild variant="ghost" className="font-bold text-muted-foreground">
						<a href={hrefTo.plain('settings')}>設定</a>
					</Button>
				</nav>
			)}
			{sheets}
		</div>
	);
}
