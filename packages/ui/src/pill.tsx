import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

const PILL_TONE = {
	neutral: { pill: 'border-border', kind: 'border-border bg-muted text-muted-foreground' },
	caution: { pill: 'border-caution/40', kind: 'border-caution/40 bg-caution/10 text-caution' },
};

interface PillProps {
	readonly compact?: boolean;
	readonly kind: JSX.Element;
	readonly tone: keyof typeof PILL_TONE;
	/** A sentence that explains the badge on hover. */
	readonly title?: string;
	readonly children: JSX.Element;
}

/** A badge in two segments: its kind on a shaded segment, then its value after a divider. */
export function Pill({ kind, tone, compact = false, title, children }: PillProps) {
	const { pill, kind: shade } = PILL_TONE[tone];
	return (
		<span
			class={cn(
				'inline-flex items-stretch overflow-hidden border whitespace-nowrap',
				compact ? 'h-4 rounded-sm text-xs leading-none *:px-1.5' : 'h-6 rounded-md *:px-2',
				pill,
			)}
			title={title}
		>
			<span class={cn('flex items-center border-r', shade)}>{kind}</span>
			<span class="flex min-w-0 items-center gap-1.5">{children}</span>
		</span>
	);
}
