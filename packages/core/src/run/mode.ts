import { FIRST_WAVE } from './score/index.ts';

/** Both modes run both conditions in waves; `lite` stops after the first wave, and `full` sizes a second wave to the verdict of each role. */
export type Mode = 'lite' | 'full';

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
