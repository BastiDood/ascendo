import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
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
			<Show when={icon} keyed>
				{icon => <span aria-hidden="true" class={cn(icon, 'max-h-lh')} />}
			</Show>
			{children}
		</span>
	);
}
