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
	'md:whitespace-nowrap max-md:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block',
	'max-md:[&_tr]:grid max-md:[&_tr]:h-auto max-md:[&_tr]:items-center max-md:[&_tr]:gap-x-3 max-md:[&_tr]:gap-y-1 max-md:[&_tr]:py-1.5 max-md:[&_th]:col-span-full max-md:[&_th]:p-0 max-md:[&_td]:p-0 max-md:[&_td:empty]:hidden',
	'max-md:[&_td[data-label]:not(:empty)]:flex max-md:[&_td]:items-center max-md:[&_td]:justify-between max-md:[&_td]:gap-1 max-md:[&_td[data-label]]:before:text-muted-foreground max-md:[&_td[data-label]]:before:text-[11px] max-md:[&_td[data-label]]:before:content-[attr(data-label)]',
);
