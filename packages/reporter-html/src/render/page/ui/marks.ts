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
export const PILL_BUTTON =
	'flex items-center hover:*:border-current/70 hover:*:bg-current/25 focus-visible:*:border-current/70 focus-visible:*:bg-current/25';

export const DETAIL_TABLE = cn(
	'@3xl/cases:whitespace-nowrap @max-3xl/cases:block @max-3xl/cases:[&_thead]:sr-only @max-3xl/cases:[&_tbody]:block',
	'@max-3xl/cases:[&_tr]:grid @max-3xl/cases:[&_tr]:h-auto @max-3xl/cases:[&_tr]:items-center @max-3xl/cases:[&_tr]:gap-x-3 @max-3xl/cases:[&_tr]:gap-y-1 @max-3xl/cases:[&_tr]:py-1.5 @max-3xl/cases:[&_th]:col-span-full @max-3xl/cases:[&_th]:p-0 @max-3xl/cases:[&_td]:p-0 @max-3xl/cases:[&_td:empty]:hidden',
	'@max-3xl/cases:[&_td[data-label]:not(:empty)]:flex @max-3xl/cases:[&_td]:items-center @max-3xl/cases:[&_td]:justify-between @max-3xl/cases:[&_td]:gap-1 @max-3xl/cases:[&_td[data-label]]:before:text-muted-foreground @max-3xl/cases:[&_td[data-label]]:before:text-[11px] @max-3xl/cases:[&_td[data-label]]:before:content-[attr(data-label)]',
);
