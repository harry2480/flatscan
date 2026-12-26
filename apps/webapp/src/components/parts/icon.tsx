import { cn } from '@/lib/utils';

const PATHS = {
	folder: 'M3 6h6l2 3h10v10H3z',
	chevron: 'M9 5l7 7l-7 7',
	close: 'M6 6l12 12M18 6L6 18',
	camera: 'M4 8h3l2-3h6l2 3h3v11H4z M12 17a3.5 3.5 0 1 0 0-7a3.5 3.5 0 0 0 0 7z',
	file: 'M6 3h9l4 4v14H6z M14 3v5h5',
	photo: 'M4 5h16v14H4z M4 16l5-5l4 4l3-3l4 4',
	crop: 'M7 3v14h14M3 7h14v14',
	wave: 'M3 8c4-3 6 3 9 0s5-3 9 0M3 16c4-3 6 3 9 0s5-3 9 0',
	tone: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M12 3v18',
	eraser: 'M4 16L14 6l6 6l-8 8H8z M9 11l6 6 M12 20h9',
	text: 'M5 6h14M12 6v13',
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, className }: { name: IconName; className?: string }) {
	return (
		<svg
			viewBox="0 0 24 24"
			aria-hidden="true"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			className={cn('size-[22px] shrink-0', className)}
		>
			<path d={PATHS[name]} />
		</svg>
	);
}
