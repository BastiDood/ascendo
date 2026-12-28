import type { JSX } from '@solidjs/web';
import { tv } from 'tailwind-variants';

type PillTone = keyof typeof pillStyle.variants.tone;
const pillStyle = tv({
	slots: {
		pill: 'inline-flex items-stretch overflow-hidden border whitespace-nowrap',
		shade: 'flex items-center border-r',
	},
	variants: {
		tone: {
			neutral: {
				pill: 'border-border',
				shade: 'border-border bg-muted text-muted-foreground',
			},
			caution: {
				pill: 'border-caution/40',
				shade: 'border-caution/40 bg-caution/10 text-caution',
			},
		},
		compact: {
			true: { pill: 'h-4 rounded-sm text-xs leading-none *:px-1.5' },
			false: { pill: 'min-h-6 max-w-full rounded-md *:px-2' },
		},
	},
});

interface PillProps {
	readonly compact?: boolean;
	/** Can hide the kind where a heading already names it. */
	readonly kindClass?: string;
	readonly kind: JSX.Element;
	readonly tone: PillTone;
	/** A sentence that explains the badge on hover. */
	readonly title?: string;
	readonly children: JSX.Element;
}

/** A badge in two segments: its kind on a shaded segment, then its value after a divider. */
export function Pill({ kind, tone, compact = false, kindClass, title, children }: PillProps) {
	const { pill, shade } = pillStyle({ tone, compact });

	return (
		<span class={pill()} title={title}>
			<span class={shade({ class: kindClass })}>{kind}</span>
			<span class="flex min-w-0 items-center gap-1.5">{children}</span>
		</span>
	);
}
