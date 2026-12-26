import { useState } from 'react';
import { TwoColumns, WarningCard, WarningText } from '@/components/parts/controls';
import { ListFrame } from '@/components/parts/frame';
import { type Book, useIsDesktop } from '@/components/parts/hooks';
import { Thumbnail } from '@/components/parts/page-image';
import { usePrintedNumbers } from '@/components/parts/use-gap';
import { Button } from '@/components/ui/button';
import type { CorrectionParameters } from '@/imaging/types';
import { hrefTo } from '@/lib/router';
import { updateProject } from '@/storage/library';
import { duplicatePages } from '@/storage/pages';
import { applyEdit } from '@/stores/processing';
import { saving } from '@/stores/save-failure';

const turnBy = (degrees: number) => (page: { correctionParameters: CorrectionParameters }) => ({
	correctionParameters: {
		...page.correctionParameters,
		rotation: ((page.correctionParameters.rotation + degrees) %
			360) as CorrectionParameters['rotation'],
	},
});

export function ReorderScreen({ book }: { book: Book }) {
	const { project, pages } = book;
	const desktop = useIsDesktop();
	const { numbers, gap } = usePrintedNumbers(book);
	const [undoStack, setUndoStack] = useState<(() => Promise<void>)[]>([]);

	/** 実行してから、元に戻す操作を積む */
	const perform = async (run: () => Promise<void>, undo: () => Promise<void>) => {
		const done = await saving(async () => {
			await run();
			return true;
		});
		if (done) setUndoStack((stack) => [...stack, undo]);
	};
	const restoreOrder = () => updateProject(project.id, { pageIds: project.pageIds });
	const reorder = (pageIds: string[]) =>
		void perform(() => updateProject(project.id, { pageIds }), restoreOrder);
	const swap = (a: number, b: number) => {
		const next = [...project.pageIds];
		[next[a], next[b]] = [next[b], next[a]];
		reorder(next);
	};
	const undo = () => {
		const last = undoStack.at(-1);
		setUndoStack(undoStack.slice(0, -1));
		if (last) void saving(last);
	};
	const addHref = (after: string) =>
		desktop
			? hrefTo.import({ bookId: project.id, after })
			: hrefTo.capture({ bookId: project.id, after });

	return (
		<ListFrame
			title="並べ替えと追加"
			active="reorder"
			back={{ href: hrefTo.book(project.id), label: '‹ 戻る' }}
			bookId={project.id}
		>
			{gap && (
				<WarningCard>
					<WarningText>
						紙面の番号で、{gap.before}ページの次が{gap.after}ページです。{gap.missing}
						ページが抜けているかもしれません。
					</WarningText>
					<TwoColumns>
						<Button
							variant="outline"
							onClick={() =>
								void perform(
									() =>
										updateProject(project.id, {
											ignoredGaps: [...project.ignoredGaps, gap.missing],
										}),
									() => updateProject(project.id, { ignoredGaps: project.ignoredGaps }),
								)
							}
						>
							このまま
						</Button>
						<Button asChild>
							<a href={addHref(project.pageIds[gap.index])}>
								{gap.missing}ページを{desktop ? '追加' : '撮る'}
							</a>
						</Button>
					</TwoColumns>
				</WarningCard>
			)}
			{undoStack.length > 0 && (
				<Button variant="outline" className="flex-none" onClick={undo}>
					1つ前に戻す
				</Button>
			)}
			{pages.map((page, i) => {
				const { rotation } = page.correctionParameters;
				const small = 'min-h-9 text-[13px]';
				return (
					<section
						key={page.id}
						aria-label={`${i + 1}ページ`}
						className="flex-none rounded-[14px] bg-card px-3 py-2"
					>
						<div className="flex items-center gap-2">
							<Thumbnail
								imageId={page.thumbnailId ?? page.originalImageId}
								className="h-11 w-8 flex-none border"
							/>
							<div className="min-w-0 flex-1">
								<div className="text-[15px] font-bold">{i + 1}ページ</div>
								<div className="truncate text-xs text-muted-foreground">
									{numbers[i] ? `紙面の番号 ${numbers[i]}` : page.sourceName}
									{rotation !== 0 && `・${rotation}度回転`}
								</div>
							</div>
							<Button
								variant="outline"
								aria-label="前へ移動"
								disabled={i === 0}
								onClick={() => swap(i, i - 1)}
							>
								↑
							</Button>
							<Button
								variant="outline"
								aria-label="後ろへ移動"
								disabled={i === pages.length - 1}
								onClick={() => swap(i, i + 1)}
							>
								↓
							</Button>
						</div>
						<div className="flex justify-between">
							<Button asChild variant="ghost" className={small}>
								<a href={addHref(page.id)}>この下に追加</a>
							</Button>
							<Button
								variant="ghost"
								className={small}
								onClick={() =>
									void perform(
										() => applyEdit([page.id], turnBy(90)),
										() => applyEdit([page.id], turnBy(270)),
									)
								}
							>
								回転
							</Button>
							<Button
								variant="ghost"
								className={small}
								onClick={() =>
									void perform(() => duplicatePages(project.id, [page.id]), restoreOrder)
								}
							>
								複製
							</Button>
							<Button
								variant="ghost"
								className={small}
								onClick={() => reorder(project.pageIds.filter((id) => id !== page.id))}
							>
								削除
							</Button>
						</div>
					</section>
				);
			})}
			{pages.length === 0 && (
				<Button asChild className="flex-none">
					<a href={hrefTo.import({ bookId: project.id })}>写真を取り込む</a>
				</Button>
			)}
		</ListFrame>
	);
}
