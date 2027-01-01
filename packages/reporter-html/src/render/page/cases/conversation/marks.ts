import { MESSAGE_MARKS, type MessageMark } from '@ascendo/reporter';
import { UNAVAILABLE_MARK } from '@ascendo/ui/score.tsx';
import { cn, tv } from 'tailwind-variants';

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

// oxlint-disable-next-line slopstopper/prefer-scalar-constants -- The timeline and its legend index the full set by message mark.
export const MARK_LABEL = {
	answered: 'Answered',
	passed: 'Passed the Blocking Graders',
	failed: 'Failed a Blocking Grader',
	unavailable: 'Blocking Grader Evidence Unavailable',
	errored: 'Session Errored',
	interrupted: 'Interrupted',
} satisfies Record<TimelineMark, string>;

export const timelineMark = tv({
	slots: { icon: '', preview: 'size-1.5 rounded-full' },
	variants: {
		mark: {
			answered: {
				icon: 'icon-[lucide--circle-dot] text-muted-foreground',
				preview: 'bg-muted-foreground',
			},
			passed: { icon: 'icon-[lucide--circle-check] text-gain', preview: 'bg-gain' },
			failed: { icon: cn(OUTCOME_BLOCKED_ICON, OUTCOME_BLOCKED_TEXT), preview: 'bg-loss' },
			unavailable: {
				icon: 'icon-[lucide--square-minus] text-caution',
				preview: cn(UNAVAILABLE_MARK, 'size-1.5 after:w-0.75'),
			},
			errored: {
				icon: cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT),
				preview: 'border border-loss',
			},
			interrupted: {
				icon: cn(OUTCOME_INTERRUPTED_ICON, OUTCOME_INTERRUPTED_TEXT),
				preview: 'border border-caution',
			},
			unsent: { preview: 'border border-muted-foreground/50' },
		},
	},
})();
