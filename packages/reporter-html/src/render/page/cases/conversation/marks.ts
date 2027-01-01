import { MESSAGE_MARKS, type MessageMark } from '@ascendo/reporter';

import {
	OUTCOME_BLOCKED_ICON,
	OUTCOME_BLOCKED_TEXT,
	OUTCOME_ERRORED_ICON,
	OUTCOME_ERRORED_TEXT,
	OUTCOME_INTERRUPTED_ICON,
	OUTCOME_INTERRUPTED_TEXT,
} from '#render/page/ui/marks.ts';

/** A message that an Attempt never sent has no mark. Its line ends before. */
export type TimelineMark = Exclude<MessageMark, 'unsent'>;

/** The marks in the order of the legend. */
export const TIMELINE_MARKS = MESSAGE_MARKS.filter(mark => mark !== 'unsent');

/** The icon stands alone. Its label serves a hover and a screen reader. */
export function appearanceOf(mark: TimelineMark) {
	switch (mark) {
		case 'answered':
			return {
				icon: 'icon-[lucide--circle-dot]',
				color: 'text-muted-foreground',
				label: 'Answered',
			};
		case 'passed':
			return {
				icon: 'icon-[lucide--circle-check]',
				color: 'text-gain',
				label: 'Passed the Blocking Graders',
			};
		case 'failed':
			return {
				icon: OUTCOME_BLOCKED_ICON,
				color: OUTCOME_BLOCKED_TEXT,
				label: 'Failed a Blocking Grader',
			};
		case 'unavailable':
			return {
				icon: 'icon-[lucide--square-minus]',
				color: 'text-caution',
				label: 'Blocking Grader Evidence Unavailable',
			};
		case 'errored':
			return {
				icon: OUTCOME_ERRORED_ICON,
				color: OUTCOME_ERRORED_TEXT,
				label: 'Session Errored',
			};
		case 'interrupted':
			return {
				icon: OUTCOME_INTERRUPTED_ICON,
				color: OUTCOME_INTERRUPTED_TEXT,
				label: 'Interrupted',
			};
	}
}
