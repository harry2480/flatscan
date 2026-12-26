import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type * as React from 'react';

import { cn } from '@/lib/utils';

const buttonVariants = cva(
	"inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-button text-sm transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[18px]",
	{
		variants: {
			variant: {
				default:
					'border-2 border-primary bg-primary font-bold text-primary-foreground hover:border-primary-hover hover:bg-primary-hover',
				outline: 'border-2 border-primary bg-card font-bold text-primary hover:bg-primary-bg',
				destructive:
					'border-2 border-destructive bg-card font-bold text-destructive hover:bg-destructive/5',
				ghost: 'text-primary hover:bg-primary/5',
				link: 'text-primary underline-offset-4 hover:underline',
			},
			size: {
				default: 'min-h-11 min-w-11 px-3',
				sm: 'min-h-9 px-3 text-[13px]',
				xs: 'min-h-8 px-3 text-[13px]',
				lg: 'min-h-[52px] px-4 text-base',
				icon: 'size-11',
			},
		},
		defaultVariants: {
			variant: 'default',
			size: 'default',
		},
	},
);

function Button({
	className,
	variant = 'default',
	size = 'default',
	asChild = false,
	...props
}: React.ComponentProps<'button'> &
	VariantProps<typeof buttonVariants> & {
		asChild?: boolean;
	}) {
	const Comp = asChild ? Slot.Root : 'button';

	return (
		<Comp
			data-slot="button"
			data-variant={variant}
			data-size={size}
			className={cn(buttonVariants({ variant, size, className }))}
			{...props}
		/>
	);
}

export { Button, buttonVariants };
