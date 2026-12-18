import { plannedRuns, type SizedCase } from '#run/score/index.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#run/wave.ts';

/** Draw the First Wave once. Append only the Attempts the Baseline comparison requests. */
export function runWaves(
	selected: number,
	draw: (from: number, to: number) => readonly SizedCase[],
) {
	const first = draw(0, FIRST_WAVE);
	const runs = plannedRuns(first, { runs: FIRST_WAVE, maxRuns: DEFAULT_MAX_RUNS }, selected);
	const final = runs === FIRST_WAVE ? first : draw(FIRST_WAVE, runs);

	return { runs, final };
}
