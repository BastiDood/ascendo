import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

interface BadgeProps {
	readonly class: string;
	readonly title?: string | undefined;
	readonly icon?: string;
	readonly children: JSX.Element;
}

export function Badge({ class: classes, title, icon, children }: BadgeProps) {
	return (
		<span class={classes} title={title}>
			{typeof icon === 'undefined' ? null : (
				<span aria-hidden="true" class={cn(icon, 'max-h-lh')} />
			)}
			{children}
		</span>
	);
}
