import { type KeyboardEvent, type PointerEvent, useState } from 'react';
import { Note, Segmented, TwoColumns } from '@/components/parts/controls';
import { ToolFrame } from '@/components/parts/frame';
import { useImageUrl } from '@/components/parts/hooks';
import { FitBox } from '@/components/parts/page-image';
import { Button } from '@/components/ui/button';
import { isConvexQuad } from '@/imaging/geometry';
import { FULL_QUAD, type Point, type Quad } from '@/imaging/types';
import { hrefTo, navigate } from '@/lib/router';
import type { PageRecord } from '@/storage/types';
import { applyCrop } from '@/stores/crop';
import { useToast } from '@/stores/toast';

const CORNER_NAMES = ['左上の角', '右上の角', '右下の角', '左下の角'];
const ARROWS: Record<string, [number, number]> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
};
const KEY_STEP = 0.005;

const clamp = (value: number, min = 0, max = 1) => Math.max(min, Math.min(max, value));
const mix = (a: Point, b: Point, t: number): Point => ({
	x: a.x + (b.x - a.x) * t,
	y: a.y + (b.y - a.y) * t,
});

export function CropScreen({ page }: { page: PageRecord }) {
	const detected = page.cropParameters?.detected ?? { corners: FULL_QUAD, splitRatio: 0.5 };
	const [corners, setCorners] = useState<Quad>(page.cropParameters?.corners ?? FULL_QUAD);
	const [spread, setSpread] = useState(page.splitParameters !== null);
	const [ratio, setRatio] = useState(page.splitParameters?.ratio ?? detected.splitRatio);
	const [imageRatio, setImageRatio] = useState(0.71);
	const [saving, setSaving] = useState(false);
	const [dragging, setDragging] = useState<number | 'split' | null>(null);
	const url = useImageUrl(page.originalImageId);
	const showToast = useToast((state) => state.show);
	const back = hrefTo.page(page.projectId, page.id);

	const moveCorner = (index: number, to: Point) =>
		setCorners(
			(current) =>
				current.map((p, i) => (i === index ? { x: clamp(to.x), y: clamp(to.y) } : p)) as Quad,
		);
	const moveSplit = (value: number) => setRatio(clamp(value, 0.2, 0.8));

	const move = (event: PointerEvent<HTMLDivElement>) => {
		if (dragging === null) return;
		const box = event.currentTarget.getBoundingClientRect();
		const point = {
			x: (event.clientX - box.left) / box.width,
			y: (event.clientY - box.top) / box.height,
		};
		if (dragging !== 'split') {
			moveCorner(dragging, point);
			return;
		}
		// 指の高さでの左右の辺の位置から、分割の割合を求める
		const at = (a: Point, b: Point) =>
			mix(a, b, clamp((point.y - a.y) / Math.max(0.01, b.y - a.y))).x;
		const left = at(corners[0], corners[3]);
		const right = at(corners[1], corners[2]);
		moveSplit((point.x - left) / Math.max(0.01, right - left));
	};
	const drop = () => setDragging(null);
	const grab = (target: number | 'split') => (event: PointerEvent) => {
		event.preventDefault();
		setDragging(target);
	};
	const nudgeCorner = (index: number) => (event: KeyboardEvent) => {
		const step = ARROWS[event.key];
		if (!step) return;
		event.preventDefault();
		const p = corners[index];
		moveCorner(index, { x: p.x + step[0] * KEY_STEP, y: p.y + step[1] * KEY_STEP });
	};

	const splitTop = mix(corners[0], corners[1], ratio);
	const splitBottom = mix(corners[3], corners[2], ratio);
	const splitMiddle = mix(splitTop, splitBottom, 0.5);
	const valid = isConvexQuad(corners);
	const percent = (value: number) => `${value * 100}%`;

	const apply = async () => {
		setSaving(true);
		const { undoRemoval } = await applyCrop(page, corners, spread ? ratio : null);
		if (undoRemoval)
			showToast('1ページにまとめ、反対側のページを外しました', { undo: undoRemoval });
		navigate(back);
	};

	return (
		<ToolFrame
			title="切り抜き"
			active="crop"
			back={{ href: back, label: '‹ 戻る' }}
			bookId={page.projectId}
			pageId={page.id}
			canvas={
				<FitBox ratio={imageRatio} className="touch-none select-none">
					<div
						className="absolute inset-0"
						onPointerMove={move}
						onPointerUp={drop}
						onPointerLeave={drop}
						onPointerCancel={drop}
					>
						{url && (
							<img
								src={url}
								alt="元の画像"
								draggable={false}
								className="pointer-events-none size-full"
								onLoad={({ currentTarget: image }) =>
									setImageRatio(image.naturalWidth / image.naturalHeight)
								}
							/>
						)}
						<svg
							viewBox="0 0 100 100"
							preserveAspectRatio="none"
							aria-hidden="true"
							className="pointer-events-none absolute inset-0 size-full"
						>
							<polygon
								points={corners.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
								className="fill-primary/10 stroke-primary"
								strokeWidth="2"
								vectorEffect="non-scaling-stroke"
							/>
							{spread && (
								<line
									x1={splitTop.x * 100}
									y1={splitTop.y * 100}
									x2={splitBottom.x * 100}
									y2={splitBottom.y * 100}
									className="stroke-primary"
									strokeWidth="3"
									strokeDasharray="9 6"
									vectorEffect="non-scaling-stroke"
								/>
							)}
						</svg>
						{spread && (
							<button
								type="button"
								role="slider"
								aria-label="分割位置"
								aria-valuemin={20}
								aria-valuemax={80}
								aria-valuenow={Math.round(ratio * 100)}
								onPointerDown={grab('split')}
								onKeyDown={(event) => {
									const step = ARROWS[event.key]?.[0];
									if (step) moveSplit(ratio + step * KEY_STEP);
								}}
								className="absolute -ml-[22px] w-11 -translate-y-1/2 cursor-ew-resize touch-none"
								style={{
									left: percent(splitMiddle.x),
									top: percent(splitMiddle.y),
									height: percent(Math.max(0.1, splitBottom.y - splitTop.y - 0.1)),
								}}
							/>
						)}
						{corners.map((p, i) => (
							<button
								key={CORNER_NAMES[i]}
								type="button"
								aria-label={CORNER_NAMES[i]}
								onPointerDown={grab(i)}
								onKeyDown={nudgeCorner(i)}
								className="absolute -mt-[22px] -ml-[22px] flex size-11 cursor-grab touch-none items-center justify-center"
								style={{ left: percent(p.x), top: percent(p.y) }}
							>
								<span className="size-[22px] rounded-full border-4 border-primary bg-card" />
							</button>
						))}
					</div>
				</FitBox>
			}
		>
			<Segmented
				label="ページの数"
				value={spread ? 'spread' : 'single'}
				options={[
					{ value: 'single', label: '1ページ' },
					{ value: 'spread', label: '見開き' },
				]}
				onChange={(value) => setSpread(value === 'spread')}
			/>
			<Note>角の丸を動かして、ページの外枠に合わせます。見開きのときは点線も動かせます。</Note>
			{!valid && (
				<p role="alert" className="text-[13px] text-destructive">
					四隅がねじれています。角の位置を直してください。
				</p>
			)}
			<TwoColumns>
				<Button
					variant="outline"
					onClick={() => {
						setCorners(detected.corners);
						setRatio(detected.splitRatio);
					}}
				>
					自動検出に戻す
				</Button>
				<Button disabled={!valid || saving} onClick={() => void apply()}>
					この範囲で切り抜く
				</Button>
			</TwoColumns>
		</ToolFrame>
	);
}
