import { type PointerEvent, useMemo, useRef, useState } from 'react';
import { RangeRow, Segmented, TwoColumns, WarningCard } from '@/components/parts/controls';
import { ToolFrame } from '@/components/parts/frame';
import { useHistory, useImageUrl } from '@/components/parts/hooks';
import { repairBounds } from '@/components/parts/repair-bounds';
import { FitBox } from '@/components/parts/page-image';
import { usePreview } from '@/components/parts/use-preview';
import { Button } from '@/components/ui/button';
import { rotatePoint, unrotatePoint } from '@/imaging/geometry';
import type { MaskDot } from '@/imaging/types';
import { hrefTo, navigate } from '@/lib/router';
import type { PageRecord } from '@/storage/types';
import { applyEdit } from '@/stores/processing';

const NO_MASK: MaskDot[] = [];

export function MaskScreen({ page }: { page: PageRecord }) {
	const { rotation } = page.correctionParameters;
	const sideways = rotation % 180 !== 0;
	const ratio = page.width ? page.width / page.height : 0.71;
	/** 円の半径は回転前の幅を基準にする。画面の幅に対する倍率 */
	const radiusScale = sideways ? 1 / ratio : 1;

	const candidate = page.issues.find((issue) => issue.kind === 'finger');
	const history = useHistory<MaskDot[]>(
		page.repairMask.length > 0 ? page.repairMask : (candidate?.dots ?? NO_MASK),
	);
	const dots = history.value;
	const [mode, setMode] = useState<'add' | 'remove'>('add');
	const [size, setSize] = useState(50);
	const [reviewing, setReviewing] = useState(false);
	const [original, setOriginal] = useState(false);
	const painting = useRef(false);

	// 塗る間は、修復する前の画像を見せる
	const before = usePreview(
		page,
		useMemo(() => (page.repairMask.length > 0 ? { repairMask: NO_MASK } : null), [page]),
	);
	const after = usePreview(
		page,
		useMemo(() => (reviewing ? { repairMask: dots } : null), [reviewing, dots]),
	);
	const saved = useImageUrl(page.processedImageId ?? page.originalImageId);
	const beforeUrl = page.repairMask.length > 0 ? before.url : saved;
	const showAfter = reviewing && !original;
	const url = showAfter ? after.url : beforeUrl;

	const paint = (event: PointerEvent<HTMLDivElement>) => {
		const box = event.currentTarget.getBoundingClientRect();
		const at = unrotatePoint(
			{ x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height },
			rotation,
		);
		const radius = (0.02 + size / 1500) / radiusScale;
		const aspect = sideways ? 1 / ratio : ratio;
		const next =
			mode === 'add'
				? [...dots, { ...at, r: radius }]
				: dots.filter((d) => Math.hypot(d.x - at.x, (d.y - at.y) / aspect) > radius);
		history.set(next, 'stroke');
	};
	const end = () => {
		painting.current = false;
		history.seal();
	};

	const back = hrefTo.page(page.projectId, page.id);
	const percent = (value: number) => `${value * 100}%`;
	const bounds = showAfter ? repairBounds({ ...page, repairMask: dots }) : null;

	const accept = async () => {
		await applyEdit([page.id], () => ({ repairMask: dots, repairState: 'accepted' }));
		navigate(back);
	};

	return (
		<ToolFrame
			title="指を消す"
			active="mask"
			back={{ href: back, label: '‹ 戻る' }}
			bookId={page.projectId}
			pageId={page.id}
			canvas={
				<FitBox ratio={ratio} className="touch-none select-none">
					<div
						data-testid="mask-canvas"
						className="absolute inset-0 cursor-crosshair overflow-hidden"
						onPointerDown={(event) => {
							if (reviewing) return;
							painting.current = true;
							paint(event);
						}}
						onPointerMove={(event) => painting.current && paint(event)}
						onPointerUp={end}
						onPointerLeave={end}
						onPointerCancel={end}
					>
						{url && (
							<img
								src={url}
								alt={showAfter ? '消したあとの画像' : '元の画像'}
								draggable={false}
								className="pointer-events-none size-full object-contain"
							/>
						)}
						{!reviewing &&
							dots.map((dot, i) => {
								const at = rotatePoint(dot, rotation);
								const width = dot.r * 2 * radiusScale;
								return (
									<div
										key={i}
										className="pointer-events-none absolute aspect-square -translate-1/2 rounded-full bg-[rgba(214,40,100,.45)]"
										style={{ left: percent(at.x), top: percent(at.y), width: percent(width) }}
									/>
								);
							})}
						{bounds && (
							<div
								className="absolute border-2 border-dashed border-guess"
								style={{
									left: percent(bounds.left),
									top: percent(bounds.top),
									width: percent(bounds.right - bounds.left),
									height: percent(bounds.bottom - bounds.top),
								}}
							/>
						)}
					</div>
				</FitBox>
			}
		>
			{reviewing ? (
				<>
					<WarningCard>
						<p className="text-[13px] leading-[1.7] font-bold text-warning">
							点線の中は周りの色で埋めています。隠れていた文字は戻りません。元の本と見比べてください。
						</p>
					</WarningCard>
					{after.failed && (
						<p role="alert" className="text-[13px] text-destructive">
							消せませんでした。元の画像は変わっていません。
						</p>
					)}
					<Button variant="outline" className="flex-none" onClick={() => setOriginal(!original)}>
						{original ? '消したあとを見る' : '元の画像を見る'}
					</Button>
					<TwoColumns>
						<Button
							variant="outline"
							onClick={() => {
								setReviewing(false);
								setOriginal(false);
							}}
						>
							範囲を直す
						</Button>
						<Button disabled={!after.url || after.failed} onClick={() => void accept()}>
							この結果を使う
						</Button>
					</TwoColumns>
				</>
			) : (
				<>
					<Segmented
						label="筆の使い方"
						value={mode}
						options={[
							{ value: 'add', label: '塗って足す' },
							{ value: 'remove', label: '消して除く' },
						]}
						onChange={setMode}
					/>
					<RangeRow label="筆の太さ" value={size} onChange={setSize} />
					<TwoColumns>
						<Button variant="outline" disabled={!history.canUndo} onClick={history.undo}>
							1つ戻す
						</Button>
						<Button
							variant="outline"
							disabled={dots.length === 0}
							onClick={() => history.set(NO_MASK)}
						>
							すべて解除
						</Button>
					</TwoColumns>
					<Button
						className="min-h-12 flex-none"
						disabled={dots.length === 0}
						onClick={() => setReviewing(true)}
					>
						塗った範囲を消してみる
					</Button>
				</>
			)}
		</ToolFrame>
	);
}
