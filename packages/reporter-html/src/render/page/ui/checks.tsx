import type { TurnCheck } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { UNAVAILABLE_MARK } from '@ascendo/ui/score.tsx';
import { TONE_NEGATIVE, TONE_NEUTRAL, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { createMemo, Show } from 'solid-js';

import { CRITICAL, OUTCOME_ERRORED_ICON } from './marks.ts';

/** The result of a Turn Assertion or the count of the assertions with that result. */
export function Outcome(props: { result: TurnCheck['result']; count?: number }) {
	const outcome = createMemo(() => outcomeOf(props.result));
	return (
		<Show when={outcome()} keyed>
			{({ tone, icon, label }) => (
				<Badge class={tone} title={label} icon={icon}>
					{props.count}
					<span class={typeof props.count === 'undefined' ? '' : 'sr-only'}>{label}</span>
				</Badge>
			)}
		</Show>
	);
}

export function outcomeOf(result: TurnCheck['result']) {
	switch (result) {
		case 'PASS':
			return { tone: TONE_POSITIVE, icon: 'icon-[lucide--check]', label: 'Pass' };
		case 'FAIL':
			return { tone: TONE_NEGATIVE, icon: OUTCOME_ERRORED_ICON, label: 'Fail' };
		case 'ERROR':
			return { tone: TONE_NEGATIVE, icon: CRITICAL, label: 'Error' };
		case 'UNAVAILABLE':
			return { tone: TONE_NEUTRAL, icon: UNAVAILABLE_MARK, label: 'Unavailable' };
	}
}
