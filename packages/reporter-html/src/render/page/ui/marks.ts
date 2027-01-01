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

export const DETAIL_TABLE = 'w-full text-right text-xs whitespace-nowrap';

/** Keep the native row groups while sharing tracks across the header and body. */
export const TABLE_SUBGRID =
	'[&_:is(thead,tbody,tr)]:col-span-full [&_:is(thead,tbody,tr)]:grid [&_:is(thead,tbody,tr)]:grid-cols-subgrid';
