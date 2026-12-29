import type { RunRecord } from '@ascendo/reporter';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { caseMark, worstOf, type Step, type Stop } from './steps.ts';

/** The messages of one Condition as dots on a line. The square at its end stands for the Case. */
export function Track({ steps, runs }: { steps: readonly Step[]; runs: readonly RunRecord[] }) {
	const marks = steps.map(({ stops }) => worstOf(stops));
	return (
		<span aria-hidden="true" class="flex h-2 items-center">
			<For each={marks}>
				{mark => (
					<>
						<span class={cn('size-1.5 shrink-0 rounded-full', markClass(mark))} />
						<span class="h-px w-2 min-w-px bg-muted-foreground/60" />
					</>
				)}
			</For>
			<Show when={marks.length > 0}>
				<span class={cn('size-1.5 shrink-0 rounded-[1px]', markClass(caseMark(runs)))} />
			</Show>
		</span>
	);
}

function markClass(mark: Stop['mark']) {
	// No Attempt sent the message.
	if (typeof mark === 'undefined') return 'border border-muted-foreground/50';

	switch (mark) {
		case 'answered':
			return 'bg-muted-foreground';
		case 'passed':
			return 'bg-gain';
		case 'failed':
			return 'bg-loss';
		case 'errored':
			return 'border border-loss';
		case 'interrupted':
			return 'border border-caution';
	}
}
