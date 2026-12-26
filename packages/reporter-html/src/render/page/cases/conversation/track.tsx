import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { worstOf, type Step, type Stop } from './steps.ts';

/** The messages of one Condition as dots on a line. The square at its end stands for the Case. */
export function Track({ steps }: { steps: readonly Step[] }) {
	const marks = steps.map(({ stops }) => worstOf(stops));
	return (
		<span aria-hidden="true" class="flex h-2 items-center">
			<For each={marks}>
				{mark => (
					<>
						<span class={cn('size-1.5 shrink-0', dotClass(mark))} />
						<span class="h-px w-2 min-w-px bg-muted-foreground/60" />
					</>
				)}
			</For>
			<Show when={marks.length > 0}>
				<span class="size-1.5 shrink-0 rounded-[1px] bg-muted-foreground" />
			</Show>
		</span>
	);
}

function dotClass(mark: Stop['mark']) {
	// No Attempt sent the message.
	if (typeof mark === 'undefined') return 'rounded-full border border-muted-foreground/50';

	switch (mark) {
		case 'answered':
			return 'rounded-full bg-muted-foreground';
		case 'passed':
			return 'rounded-full bg-gain';
		case 'failed':
			return 'rounded-full bg-loss';
		case 'errored':
			return 'rounded-full border border-loss';
		case 'interrupted':
			return 'rounded-full border border-caution';
	}
}
