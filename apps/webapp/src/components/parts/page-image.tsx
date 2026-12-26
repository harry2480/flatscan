import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { useImageUrl } from './hooks';

/** 縦横比を保ったまま、親の大きさに収める */
export function FitBox({
	ratio,
	children,
	className,
}: {
	ratio: number;
	children: ReactNode;
	className?: string;
}) {
	return (
		<div className="flex h-full w-full items-center justify-center [container-type:size]">
			<div
				className={cn('relative', className)}
				style={{ width: `min(100cqw, ${100 * ratio}cqh)`, aspectRatio: ratio }}
			>
				{children}
			</div>
		</div>
	);
}

export function Thumbnail({
	imageId,
	alt = '',
	className,
}: {
	imageId: string | null;
	alt?: string;
	className?: string;
}) {
	const url = useImageUrl(imageId);
	return (
		<div className={cn('overflow-hidden bg-card', className)}>
			{url && <img src={url} alt={alt} draggable={false} className="size-full object-contain" />}
		</div>
	);
}
