import type { FinishedRun } from '@ascendo/reporter';
import { For, Show } from 'solid-js';

import { RunCell } from '#render/page/cases/marks.tsx';

import { timelineMark } from './marks.ts';
import { worstOf, type Step } from './steps.ts';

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
		<span aria-hidden="true" class="flex h-2 items-center *:shrink-0">
			<For each={marks}>
				{mark => (
					<>
						<span class={timelineMark.preview({ mark: mark ?? 'unsent' })} />
						<span class="h-px w-2 bg-muted-foreground/60" />
					</>
				)}
			</For>
			<Show
				when={preview}
				keyed
				fallback={<span class="size-1.5 rounded-[1px] border border-muted-foreground/50" />}
			>
				{run => (
					<span class="grid size-1.5 place-content-center *:scale-60">
						<RunCell run={run} />
					</span>
				)}
			</Show>
		</span>
	);
}
