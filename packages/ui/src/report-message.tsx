import type { JSX } from '@solidjs/web';
import { tv } from 'tailwind-variants';

const iconStyle = tv({
	base: 'mt-0.5 size-4 shrink-0',
	variants: {
		tone: {
			loading: 'icon-[lucide--loader-circle] animate-spin text-muted-foreground',
			info: 'icon-[lucide--info] text-muted-foreground',
			error: 'icon-[lucide--circle-alert] text-loss',
		},
	},
});

export type MessageTone = keyof typeof iconStyle.variants.tone;

interface MessageProps {
	readonly tone: MessageTone;
	readonly children: JSX.Element;
}

/** A message that takes the place of the report, such as while it loads or after it fails. */
export function ReportMessage({ tone, children }: MessageProps) {
	return (
		<main aria-live="polite" class="flex min-h-screen items-center justify-center p-6">
			<div class="flex max-w-prose items-start gap-3 rounded-md border bg-card px-4 py-3 text-sm">
				<span aria-hidden="true" class={iconStyle({ tone })} />
				<p class="min-w-0 wrap-anywhere">{children}</p>
			</div>
		</main>
	);
}
