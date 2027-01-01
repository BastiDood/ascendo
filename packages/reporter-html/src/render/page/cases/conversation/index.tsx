import { CONDITIONS, type Condition, type RunRecord } from '@ascendo/reporter';
import { Popover } from '@ascendo/ui/popover.tsx';
import { For } from 'solid-js';

import { caseCells, stepOf } from './steps.ts';
import { Timeline } from './timeline.tsx';
import { Track } from './track.tsx';

export { MARK_LABEL, timelineMark, TIMELINE_MARKS } from './marks.ts';

interface ConversationProps {
	readonly id: string;
	readonly before: readonly string[];
	readonly runs: Readonly<Record<Condition, readonly RunRecord[]>>;
}

/** A small line for each Condition with a dot for each earlier message. Its popover shows every Attempt. */
export function ConversationButton({ id, before, runs }: ConversationProps) {
	const label = [`Conversation of ${id}. Earlier messages: ${before.length}.`];
	const lanes = CONDITIONS.map(condition => {
		const own = runs[condition];
		const steps = before.map((_, index) => stepOf(own, index));
		const { cells, preview } = caseCells(own, before.length);
		return { condition, runs: own, steps, cells, preview };
	});
	if (lanes.some(({ runs }) => runs.some(({ status }) => status === 'blocked'))) {
		label.push('A Grader blocked at least one Run.');
	}
	if (
		lanes.some(({ runs }) =>
			runs.some(run => run.status === 'interrupted' && run.reason === 'prerequisite'),
		)
	) {
		label.push('A Run ended when Blocking Grader Evidence was Unavailable.');
	}
	return (
		<Popover
			id={`conversation-${id}`}
			placement="across"
			panelClass="m-2 w-fit max-w-[calc(100dvw-1.5rem)] max-h-[calc(100dvh-1.5rem)] justify-self-center @2xl/cases:m-3 @2xl/cases:px-4 @2xl/cases:pb-4"
			label={label.join(' ')}
			class="flex min-h-7 items-center rounded-md border px-1.5 hover:bg-muted"
			trigger={
				<span class="flex flex-col gap-0.5">
					<For each={lanes}>
						{({ steps, preview }) => <Track steps={steps} preview={preview} />}
					</For>
				</span>
			}
		>
			<Timeline id={id} before={before} lanes={lanes.filter(({ runs }) => runs.length > 0)} />
		</Popover>
	);
}
