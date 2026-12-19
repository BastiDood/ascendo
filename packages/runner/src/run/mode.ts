import { CONDITIONS, type Mode } from '@ascendo/reporter';

import { FIRST_WAVE } from './wave.ts';

export const REFRESH_SCOPES = ['all', ...CONDITIONS] as const;
export type { Mode } from '@ascendo/reporter';

/**
 * The most runs of each case in each condition that the waves of a role plan. `lite` is `full`
 * capped at its first wave, so that a later `full` reuses the attempts of `lite` from the cache and
 * runs only its second wave.
 */
export function maxRunsOf(mode: Mode, configured: number) {
	switch (mode) {
		case 'lite':
			return FIRST_WAVE;
		case 'full':
			return configured;
	}
}
