import type { FinishedRun } from '@ascendo/reporter';
import { UNAVAILABLE_MARK } from '@ascendo/ui/score.tsx';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { RunCell } from '#render/page/cases/marks.tsx';

import { worstOf, type Step, type Stop } from './steps.ts';

/** The messages of one Condition as marks on a line. The square at its end stands for the Case. */
export function Track({
	steps,
	preview,
}: {
	steps: readonly Step[];
	preview: FinishedRun | undefined;
}) {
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
			<Show
				when={preview}
				keyed
				fallback={
					<span class="size-1.5 shrink-0 rounded-[1px] border border-muted-foreground/50" />
				}
			>
				{run => (
					<span class="grid size-1.5 shrink-0 place-content-center *:scale-60">
						<RunCell run={run} />
					</span>
				)}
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
		case 'unavailable':
			return cn(UNAVAILABLE_MARK, 'size-1.5 after:w-0.75');
		case 'interrupted':
			return 'border border-caution';
	}
}
