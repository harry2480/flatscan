import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

export function Card({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<section
			className={cn('flex flex-none flex-col gap-2.5 rounded-[14px] bg-card p-3.5', className)}
		>
			{children}
		</section>
	);
}

export function WarningCard({ children, className }: { children: ReactNode; className?: string }) {
	return <Card className={cn('bg-warning-bg', className)}>{children}</Card>;
}

export function WarningText({ children }: { children: ReactNode }) {
	return <p className="text-sm leading-[1.7] font-bold text-warning">{children}</p>;
}

export function Note({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<p className={cn('text-[13px] leading-[1.7] text-muted-foreground', className)}>{children}</p>
	);
}

export function CardTitle({ children }: { children: ReactNode }) {
	return <h2 className="text-[15px] leading-[1.7] font-bold">{children}</h2>;
}

export function TwoColumns({ children }: { children: ReactNode }) {
	return <div className="grid flex-none grid-cols-2 gap-2">{children}</div>;
}

interface SegmentedProps<T extends string> {
	label: string;
	options: { value: T; label: string; disabled?: boolean }[];
	value: T;
	onChange: (value: T) => void;
}

/** 横に並べた選択肢。1 つだけ選べる */
export function Segmented<T extends string>({
	label,
	options,
	value,
	onChange,
}: SegmentedProps<T>) {
	return (
		<div
			role="group"
			aria-label={label}
			className="grid flex-none gap-0.5 rounded-xl bg-secondary p-[3px]"
			style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
		>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					aria-pressed={option.value === value}
					disabled={option.disabled}
					onClick={() => onChange(option.value)}
					className={cn(
						'min-h-10 truncate rounded-[10px] px-1 text-[13px] font-bold disabled:opacity-40',
						option.value === value && 'bg-card',
					)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}

interface RangeRowProps {
	label: string;
	value: number;
	onChange: (value: number) => void;
	onCommit?: () => void;
}

export function RangeRow({ label, value, onChange, onCommit }: RangeRowProps) {
	return (
		<label className="flex min-h-10 flex-none items-center gap-3 text-[13px]">
			<span className="w-[88px]">{label}</span>
			<input
				type="range"
				min={0}
				max={100}
				value={value}
				onChange={(event) => onChange(event.target.valueAsNumber)}
				onPointerUp={onCommit}
				onKeyUp={onCommit}
				onBlur={onCommit}
				className="min-w-0 flex-1"
			/>
		</label>
	);
}

export function CheckRow({
	label,
	checked,
	onChange,
}: {
	label: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
}) {
	return (
		<label className="flex min-h-10 items-center gap-2 text-sm">
			<input
				type="checkbox"
				checked={checked}
				onChange={(event) => onChange(event.target.checked)}
				className="size-4"
			/>
			{label}
		</label>
	);
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
	const percent = Math.round(Math.max(0, Math.min(1, value)) * 100);
	return (
		<div
			role="progressbar"
			aria-label={label}
			aria-valuenow={percent}
			aria-valuemin={0}
			aria-valuemax={100}
			className="h-2 overflow-hidden rounded bg-secondary"
		>
			<div className="h-full bg-primary" style={{ width: `${percent}%` }} />
		</div>
	);
}

export function SearchField({
	label,
	placeholder,
	value,
	onChange,
	className,
	autoFocus,
}: {
	label: string;
	placeholder: string;
	value: string;
	onChange: (value: string) => void;
	className?: string;
	autoFocus?: boolean;
}) {
	return (
		<input
			type="search"
			aria-label={label}
			placeholder={placeholder}
			value={value}
			autoFocus={autoFocus}
			onChange={(event) => onChange(event.target.value)}
			className={cn(
				'h-10 w-full flex-none rounded-xl bg-secondary px-3.5 text-[15px] placeholder:text-muted-foreground',
				className,
			)}
		/>
	);
}

export function BottomSheet({
	title,
	onClose,
	children,
}: {
	title: string;
	onClose: () => void;
	children: ReactNode;
}) {
	return (
		<Sheet open onOpenChange={(open) => !open && onClose()}>
			<SheetContent
				side="bottom"
				showCloseButton={false}
				className="max-h-[80dvh] gap-2.5 overflow-auto rounded-t-[20px] border-0 bg-card px-5 pt-4 pb-6"
			>
				<div className="flex items-center justify-between">
					<SheetTitle className="text-lg font-bold">{title}</SheetTitle>
					<SheetClose asChild>
						<Button variant="ghost">閉じる</Button>
					</SheetClose>
				</div>
				<SheetDescription className="sr-only">{title}の操作</SheetDescription>
				{children}
			</SheetContent>
		</Sheet>
	);
}
