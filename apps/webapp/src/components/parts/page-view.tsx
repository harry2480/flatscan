import { useState } from 'react';
import type { PageRecord } from '@/storage/types';
import { useRenderQueue } from '@/stores/processing';
import { useImageUrl } from './hooks';
import { repairBounds } from './repair-bounds';
import { FitBox } from './page-image';

/** 補正後のページ、または元の画像を表示する */
export function PageView({ page, original }: { page: PageRecord; original: boolean }) {
	const { stopped, resume } = useRenderQueue();
	const [originalRatio, setOriginalRatio] = useState<{ id: string; value: number } | null>(null);
	const showOriginal = original || !page.processedImageId;
	const imageId = showOriginal ? page.originalImageId : page.processedImageId;
	const url = useImageUrl(imageId);
	const ratio = showOriginal
		? originalRatio?.id === page.originalImageId
			? originalRatio.value
			: 0.71
		: page.width / page.height;
	const bounds = showOriginal ? null : repairBounds(page);
	const percent = (value: number) => `${value * 100}%`;

	return (
		<div className="relative h-full w-full">
			<FitBox ratio={ratio}>
				{url && (
					<img
						src={url}
						alt={showOriginal ? '元の画像' : '補正後の画像'}
						draggable={false}
						className="size-full object-contain"
						onLoad={({ currentTarget: image }) => {
							if (!showOriginal) return;
							setOriginalRatio({
								id: page.originalImageId,
								value: image.naturalWidth / image.naturalHeight,
							});
						}}
					/>
				)}
				{bounds && (
					<div
						role="img"
						aria-label="修復した範囲"
						className="absolute border-2 border-dashed border-guess"
						style={{
							left: percent(bounds.left),
							top: percent(bounds.top),
							width: percent(bounds.right - bounds.left),
							height: percent(bounds.bottom - bounds.top),
						}}
					/>
				)}
			</FitBox>
			{page.processingStatus === 'pending' && (
				<div
					role="status"
					className="absolute inset-x-0 top-2 mx-auto flex w-fit items-center rounded-full bg-foreground px-3 text-xs text-white"
				>
					<span className="py-1.5">{stopped ? '処理を中止しています' : '処理中…'}</span>
					{stopped && (
						<button type="button" className="min-h-9 pl-3 underline" onClick={resume}>
							残りを続ける
						</button>
					)}
				</div>
			)}
		</div>
	);
}
