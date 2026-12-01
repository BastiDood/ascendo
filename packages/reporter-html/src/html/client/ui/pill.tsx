import type { JSX } from '@solidjs/web';

const PILL_TONE = {
	neutral: { pill: 'border-border', kind: 'border-border bg-muted text-muted-foreground' },
	caution: { pill: 'border-caution/40', kind: 'border-caution/40 bg-caution/10 text-caution' },
};

interface PillProps {
	readonly kind: JSX.Element;
	readonly tone: keyof typeof PILL_TONE;
	/** A sentence that explains the badge on hover. */
	readonly title?: string;
	readonly children: JSX.Element;
}

/** A badge in two segments: its kind on a shaded segment, then its value after a divider. */
export function Pill({ kind, tone, title, children }: PillProps) {
	const { pill, kind: shade } = PILL_TONE[tone];
	return (
		<span
			class={`inline-flex h-7 items-stretch overflow-hidden rounded-md border whitespace-nowrap ${pill}`}
			title={title}
		>
			<span class={`flex items-center border-r px-2 ${shade}`}>{kind}</span>
			<span class="flex items-center gap-1.5 px-2">{children}</span>
		</span>
	);
}
