import { useMemo, useState } from 'react';
import { CheckRow, Note, RangeRow, Segmented, TwoColumns } from '@/components/parts/controls';
import { ToolFrame } from '@/components/parts/frame';
import { type Book, useHistory, useImageUrl } from '@/components/parts/hooks';
import { FitBox } from '@/components/parts/page-image';
import { usePreview } from '@/components/parts/use-preview';
import { Button } from '@/components/ui/button';
import type { CorrectionParameters } from '@/imaging/types';
import { hrefTo } from '@/lib/router';
import type { PageRecord } from '@/storage/types';
import { applyEdit } from '@/stores/processing';
import { useSelectedPages } from '@/stores/selection';
import { useToast } from '@/stores/toast';

type Scope = 'page' | 'selected' | 'all';

export function ToneScreen({ book, page }: { book: Book; page: PageRecord }) {
	const history = useHistory<CorrectionParameters>(page.correctionParameters);
	const tone = history.value;
	const selected = useSelectedPages(book.project.id, book.project.pageIds);
	const [scope, setScope] = useState<Scope>(selected.length > 0 ? 'selected' : 'page');
	const showToast = useToast((state) => state.show);
	const changed = history.canUndo || history.canRedo;
	const preview = usePreview(
		page,
		useMemo(() => (changed ? { correctionParameters: tone } : null), [changed, tone]),
	);
	const saved = useImageUrl(page.processedImageId ?? page.originalImageId);
	const url = preview.url ?? saved;

	const change = (patch: Partial<CorrectionParameters>, mergeKey?: string) =>
		history.set({ ...tone, ...patch }, mergeKey);
	const slider = (key: 'brightness' | 'contrast' | 'sharpness', label: string) => (
		<RangeRow
			label={label}
			value={tone[key]}
			onChange={(value) => change({ [key]: value }, key)}
			onCommit={history.seal}
		/>
	);

	const total = book.pages.length;
	const apply = async () => {
		const ids = { page: [page.id], selected, all: book.project.pageIds }[scope];
		const before = new Map(book.pages.map((p) => [p.id, p.correctionParameters]));
		await applyEdit(ids, (p) => ({
			// 向きとゆがみはページごとに違うため、色だけを反映する
			correctionParameters: {
				...tone,
				rotation: p.correctionParameters.rotation,
				curve: p.correctionParameters.curve,
				autoCurve: p.correctionParameters.autoCurve,
			},
		}));
		const target = {
			page: 'このページ',
			selected: `選んだ${selected.length}ページ`,
			all: `全${total}ページ`,
		};
		showToast(`${target[scope]}に反映しました`, {
			undo: () =>
				applyEdit(ids, (p) => ({
					correctionParameters: before.get(p.id) ?? p.correctionParameters,
				})),
		});
	};

	return (
		<ToolFrame
			title="色の調整"
			active="tone"
			back={{ href: hrefTo.page(page.projectId, page.id), label: '‹ 戻る' }}
			bookId={page.projectId}
			pageId={page.id}
			canvas={
				<FitBox ratio={page.width ? page.width / page.height : 0.71}>
					{url && <img src={url} alt="調整した見本" className="size-full object-contain" />}
				</FitBox>
			}
		>
			<Segmented
				label="色"
				value={tone.colorMode}
				options={[
					{ value: 'color', label: 'カラー' },
					{ value: 'gray', label: 'グレー' },
					{ value: 'bw', label: '白黒' },
				]}
				onChange={(colorMode) => change({ colorMode })}
			/>
			{slider('brightness', '明るさ')}
			{slider('contrast', 'コントラスト')}
			<div className="flex flex-none flex-wrap gap-x-3.5">
				<CheckRow
					label="明るさを自動で整える"
					checked={tone.autoTone}
					onChange={(autoTone) => change({ autoTone })}
				/>
				<CheckRow
					label="影を軽くする"
					checked={tone.removeShadow}
					onChange={(removeShadow) => change({ removeShadow })}
				/>
				<CheckRow
					label="ざらつきを減らす"
					checked={tone.denoise}
					onChange={(denoise) => change({ denoise })}
				/>
				<CheckRow
					label="裏写りを減らす"
					checked={tone.reduceBleed}
					onChange={(reduceBleed) => change({ reduceBleed })}
				/>
			</div>
			{slider('sharpness', 'くっきり')}
			{preview.failed && (
				<p role="alert" className="text-[13px] text-destructive">
					見本を作れませんでした。元の画像は変わっていません。
				</p>
			)}
			<TwoColumns>
				<Button variant="outline" disabled={!history.canUndo} onClick={history.undo}>
					元に戻す
				</Button>
				<Button variant="outline" disabled={!history.canRedo} onClick={history.redo}>
					やり直す
				</Button>
			</TwoColumns>
			<Note className="font-bold">反映する範囲</Note>
			<Segmented
				label="反映する範囲"
				value={scope}
				options={[
					{ value: 'page', label: 'このページ' },
					{
						value: 'selected',
						label: selected.length > 0 ? `選んだ${selected.length}ページ` : '選んだページ',
						disabled: selected.length === 0,
					},
					{ value: 'all', label: `全${total}ページ` },
				]}
				onChange={setScope}
			/>
			<Button className="min-h-12 flex-none" onClick={() => void apply()}>
				反映する
			</Button>
		</ToolFrame>
	);
}
