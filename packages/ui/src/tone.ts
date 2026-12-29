import { cn, tv } from 'tailwind-variants';

export const badge = tv({
	base: 'border font-medium',
	variants: {
		compact: {
			true: 'inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs leading-none whitespace-nowrap',
			false: 'rounded px-2 py-1.5',
		},
		tone: {
			neutral: 'border-border text-foreground',
			positive: 'border-gain/40 bg-gain/10 text-gain dark:bg-gain/15',
			info: 'border-info/40 bg-info/10 text-info dark:bg-info/15',
			caution: 'border-caution/40 bg-caution/10 text-caution dark:bg-caution/15',
			negative: 'border-loss/40 bg-loss/10 text-loss dark:bg-loss/15',
		},
	},
	defaultVariants: { compact: true },
});

export const TONE_NEUTRAL = badge({ tone: 'neutral' });
export const TONE_POSITIVE = badge({ tone: 'positive' });
export const TONE_INFO = badge({ tone: 'info' });
export const TONE_CAUTION = badge({ tone: 'caution' });
export const TONE_NEGATIVE = badge({ tone: 'negative' });

export const ELEVATED_CAUTION = 'text-orange-700 dark:text-orange-400';
export const UNRESOLVED = cn('icon-[lucide--circle-alert]', ELEVATED_CAUTION);
export const ELEVATED_BADGE = badge({
	class: cn(
		'border-orange-700/40 bg-orange-700/10 dark:border-orange-400/40 dark:bg-orange-400/15',
		ELEVATED_CAUTION,
	),
});
