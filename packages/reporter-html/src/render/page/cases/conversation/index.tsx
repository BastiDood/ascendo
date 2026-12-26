import { CONDITIONS } from '@ascendo/reporter';
import { Popover } from '@ascendo/ui/popover.tsx';
import { For } from 'solid-js';

import { stepOf } from './steps.ts';
import { Timeline, type ConversationProps } from './timeline.tsx';
import { Track } from './track.tsx';

export { appearanceOf, TIMELINE_MARKS } from './marks.ts';

/** A small line for each Condition with a dot for each earlier message. Its popover shows every Attempt. */
export function ConversationButton({ id, before, runs }: ConversationProps) {
	const label = [`Conversation of ${id}. Earlier messages: ${before.length}.`];
	if (CONDITIONS.some(condition => runs[condition].some(({ status }) => status === 'blocked'))) {
		label.push('A Grader blocked at least one Run.');
	}
	return (
		<Popover
			id={`conversation-${id}`}
			label={label.join(' ')}
			class="flex min-h-7 items-center rounded-md border px-1.5 hover:bg-muted"
			panelClass="max-w-[calc(100dvw-1.5rem)]"
			trigger={
				<span class="flex flex-col gap-0.5">
					<For each={CONDITIONS}>
						{condition => (
							<Track
								steps={before.map((_, index) => stepOf(runs[condition], index))}
							/>
						)}
					</For>
				</span>
			}
		>
			<Timeline id={id} before={before} runs={runs} />
		</Popover>
	);
}
