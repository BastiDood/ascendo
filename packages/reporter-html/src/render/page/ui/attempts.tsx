import { Badge } from '@ascendo/ui/badge.tsx';
import { TONE_NEGATIVE } from '@ascendo/ui/tone.ts';
import { For } from 'solid-js';

import { ELEVATED_BADGE } from './marks.ts';

interface AttemptPillsProps {
	readonly attempts: readonly number[];
	readonly kind: 'Missed' | 'Incomplete';
}

export function AttemptPills({ attempts, kind }: AttemptPillsProps) {
	const tone = kind === 'Missed' ? TONE_NEGATIVE : ELEVATED_BADGE;

	return (
		<span class="inline-flex flex-wrap items-center gap-1 tabular-nums">
			<For each={attempts}>
				{attempt => (
					<Badge class={tone} title={`${kind} Plugin Attempt #${attempt}`}>
						#{attempt}
					</Badge>
				)}
			</For>
		</span>
	);
}
