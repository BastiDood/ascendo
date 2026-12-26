import { badge } from '@ascendo/ui/tone.ts';
import { cn } from 'tailwind-variants';

/** The icons of an attempt without a score, which the case list and the summary strip share. */
export const OUTCOME_ERRORED_ICON = 'icon-[lucide--circle-x]';
export const OUTCOME_ERRORED_TEXT = 'text-loss';
/** A Grader of an earlier message ended the attempt. */
export const OUTCOME_BLOCKED_ICON = 'icon-[lucide--ban]';
export const OUTCOME_BLOCKED_TEXT = 'text-loss';
export const OUTCOME_INTERRUPTED_ICON = 'icon-[lucide--circle-pause]';
export const OUTCOME_INTERRUPTED_TEXT = 'text-caution';

export const CRITICAL = 'icon-[lucide--triangle-alert] text-loss';
export const ELEVATED_CAUTION = 'text-orange-700 dark:text-orange-400';
export const UNRESOLVED = cn('icon-[lucide--circle-alert]', ELEVATED_CAUTION);
export const ELEVATED_BADGE = badge({
	class: cn(
		'border-orange-700/40 bg-orange-700/10 dark:border-orange-400/40 dark:bg-orange-400/15',
		ELEVATED_CAUTION,
	),
});
export const PILL_BUTTON =
	'flex items-center hover:*:border-current/70 hover:*:bg-current/25 focus-visible:*:border-current/70 focus-visible:*:bg-current/25';

export const DETAIL_TABLE = cn(
	'sm:whitespace-nowrap max-sm:block max-sm:[&_thead]:sr-only max-sm:[&_tbody]:block',
	'max-sm:[&_tr]:grid max-sm:[&_tr]:h-auto max-sm:[&_tr]:items-center max-sm:[&_tr]:gap-x-3 max-sm:[&_tr]:gap-y-1 max-sm:[&_tr]:py-1.5 max-sm:[&_th]:col-span-full max-sm:[&_th]:p-0 max-sm:[&_td]:p-0 max-sm:[&_td:empty]:hidden',
	'max-sm:[&_td[data-label]:not(:empty)]:flex max-sm:[&_td]:items-center max-sm:[&_td]:justify-between max-sm:[&_td]:gap-1 max-sm:[&_td[data-label]]:before:text-muted-foreground max-sm:[&_td[data-label]]:before:text-[11px] max-sm:[&_td[data-label]]:before:content-[attr(data-label)]',
);
