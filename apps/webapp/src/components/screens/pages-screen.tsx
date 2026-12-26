import { useState } from 'react';
import type { Book } from '@/components/parts/hooks';
import { BookTitle } from '@/components/parts/book-title';
import { Icon } from '@/components/parts/icon';
import { Thumbnail } from '@/components/parts/page-image';
import { openPageHref } from '@/components/parts/page-links';
import { Toast } from '@/components/parts/toast';
import { usePrintedNumbers } from '@/components/parts/use-gap';
import { Button } from '@/components/ui/button';
import { hrefTo } from '@/lib/router';
import { cn } from '@/lib/utils';
import { updateProject } from '@/storage/library';
import { issueLabel, openIssues } from '@/storage/review';
import type { PageRecord } from '@/storage/types';
import { useRenderQueue } from '@/stores/processing';
import { queueProgress } from '@/stores/queue';
import { saving } from '@/stores/save-failure';
import { useSelectedPages, useSelection } from '@/stores/selection';
import { useToast } from '@/stores/toast';

function PageTile({ page }: { page: PageRecord }) {
	const [issue] = openIssues(page);
	return (
		<div
			className={cn(
				'relative aspect-[164/230] w-full overflow-hidden border bg-card',
				issue && 'border-2 border-warning',
			)}
		>
			<Thumbnail
				imageId={page.thumbnailId ?? page.originalImageId}
				className={cn('size-full', !page.thumbnailId && 'opacity-40')}
			/>
			{page.processingStatus === 'pending' && (
				<span className="absolute inset-x-0 top-0 bg-card/90 px-2 py-1.5 text-left text-xs text-muted-foreground">
					処理中
				</span>
			)}
			{issue && (
				<span className="absolute inset-x-0 bottom-0 bg-warning-bg px-2 py-1.5 text-left text-xs font-bold text-warning">
					{issueLabel(issue)}
				</span>
			)}
		</div>
	);
}

function ProcessingLink() {
	const { items, stopped } = useRenderQueue();
	const { active, finished, total } = queueProgress(items);
	if (!active) return null;
	return (
		<Button asChild variant="ghost" size="sm" className="mx-4 mb-2">
			<a href={hrefTo.plain('progress')}>
				{stopped ? '処理を中止しています' : '処理しています'}（{finished} / {total}ページ）
			</a>
		</Button>
	);
}

/** スマートフォンのページ一覧 */
export function PagesScreen({ book }: { book: Book }) {
	const { project, pages } = book;
	const [selecting, setSelecting] = useState(false);
	const { toggle, clear } = useSelection();
	const picked = useSelectedPages(project.id, project.pageIds);
	const showToast = useToast((state) => state.show);
	const { gap } = usePrintedNumbers(book);

	const toCheck = pages.filter((page) => openIssues(page).length > 0);
	const remove = async () => {
		const before = project.pageIds;
		await saving(async () => {
			await updateProject(project.id, { pageIds: before.filter((id) => !picked.includes(id)) });
			showToast(`${picked.length}ページを削除しました`, {
				undo: () => updateProject(project.id, { pageIds: before }),
			});
		});
		clear();
		setSelecting(false);
	};
	const none = picked.length === 0;

	return (
		<div className="flex h-full flex-col">
			<header className="flex flex-none items-center gap-2 p-3">
				<Button asChild variant="ghost">
					<a href={hrefTo.home(project.folderId)} aria-label="本棚へ戻る">
						‹ 戻る
					</a>
				</Button>
				<h1 className="sr-only">{project.name}</h1>
				<BookTitle project={project} className="text-2xl" />
				<Button
					variant="ghost"
					onClick={() => {
						clear();
						setSelecting(!selecting);
					}}
				>
					{selecting ? '完了' : '選択'}
				</Button>
			</header>
			<ProcessingLink />
			{toCheck.length > 0 && (
				<a
					href={openPageHref(toCheck[0])}
					className="mx-4 mb-3 flex min-h-12 flex-none items-center justify-between rounded-[14px] bg-warning-bg px-4 text-sm font-bold text-warning"
				>
					<span>{toCheck.length}ページだけ確認してください</span>
					<Icon name="chevron" className="size-[18px]" />
				</a>
			)}
			{gap && (
				<Button asChild variant="outline" className="mx-4 mb-3">
					<a href={hrefTo.reorder(project.id)}>ページの抜けがあるかもしれません</a>
				</Button>
			)}
			<main className="grid min-h-0 flex-1 grid-cols-2 content-start gap-x-2.5 gap-y-3 overflow-auto px-4 pb-3 sm:grid-cols-4">
				{pages.map((page, index) => {
					const on = picked.includes(page.id);
					return selecting ? (
						<button
							key={page.id}
							type="button"
							aria-pressed={on}
							onClick={() => toggle(project.id, page.id)}
							className={cn(
								'flex flex-col items-center gap-1',
								on && '[&>div]:outline-3 [&>div]:outline-primary',
							)}
						>
							<PageTile page={page} />
							<span className="text-xs font-bold">{on ? `選択中 ${index + 1}` : index + 1}</span>
						</button>
					) : (
						<a
							key={page.id}
							href={openPageHref(page)}
							aria-label={`${index + 1}ページ`}
							className="flex flex-col items-center gap-1 text-muted-foreground"
						>
							<PageTile page={page} />
							<span className="text-xs">{index + 1}</span>
						</a>
					);
				})}
				{pages.length === 0 && (
					<p className="col-span-full text-sm leading-[1.8] text-muted-foreground">
						ページがありません。「追加」から撮影するか、写真を取り込んでください。
					</p>
				)}
			</main>
			<Toast />
			{selecting ? (
				<div className="flex flex-none justify-around gap-1 border-t bg-card px-4 pt-3 pb-5">
					<Button asChild variant="outline">
						<a href={hrefTo.reorder(project.id)}>回転・複製</a>
					</Button>
					<Button asChild={!none} variant="outline" disabled={none}>
						{none ? '色を直す' : <a href={hrefTo.page(project.id, picked[0], 'tone')}>色を直す</a>}
					</Button>
					<Button asChild variant="outline">
						<a href={hrefTo.reorder(project.id)}>並べ替え</a>
					</Button>
					<Button variant="destructive" disabled={none} onClick={() => void remove()}>
						削除
					</Button>
				</div>
			) : (
				<div className="flex flex-none gap-2 border-t bg-card px-4 pt-3 pb-5">
					<Button asChild variant="outline" size="lg" className="text-sm">
						<a href={hrefTo.capture({ bookId: project.id })}>
							<Icon name="camera" />
							追加
						</a>
					</Button>
					<Button asChild size="lg" className="flex-1">
						<a href={hrefTo.export(project.id)}>
							<Icon name="file" />
							PDFにする
						</a>
					</Button>
				</div>
			)}
		</div>
	);
}
