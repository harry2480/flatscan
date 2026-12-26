import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useToast } from '@/stores/toast';

export function Toast({ className }: { className?: string }) {
	const { message, undo } = useToast();
	return (
		<div role="status" className={cn('flex-none', className)}>
			{message && (
				<div className="mx-4 mb-2 flex min-h-11 items-center justify-between gap-2 rounded-[14px] bg-foreground py-0 pr-1 pl-4 text-[13px] text-white">
					<span className="py-2">{message}</span>
					{undo && (
						<Button
							variant="ghost"
							className="text-white underline hover:bg-white/10"
							onClick={() => void undo()}
						>
							元に戻す
						</Button>
					)}
				</div>
			)}
		</div>
	);
}
