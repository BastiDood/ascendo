import { chooseGeneration, type StoredAttempt } from '#run/generation.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#run/wave.ts';

import { runTrial, type Draw, type Outcome, type Random } from './index.ts';

const CASES = 18;
const EXCERPT = 'example:body:skills/example/SKILL.md';
const EXPOSURE = 0.12;
const PASS = { status: 'completed', score: 1 } satisfies Draw;

interface Attempt extends StoredAttempt {
	readonly draw: Draw;
}

class Generation {
	readonly number: number;
	readonly attempts: Attempt[];

	constructor(number: number, attempts: Attempt[] = []) {
		this.number = number;
		this.attempts = attempts;
	}
}

/** One full Invocation against the original perfect Pin. Each edit changes only this skill body. */
export function successiveEdits(random: Random) {
	const pin = { runs: FIRST_WAVE, total: FIRST_WAVE };
	const history = Array.from({ length: CASES }, () => {
		const attempts = Array.from({ length: FIRST_WAVE }, () =>
			attemptOf(random() < EXPOSURE, 'original', 1),
		);
		const plugin = [new Generation(1, attempts)];
		return { baseline: Array.from({ length: FIRST_WAVE }, () => PASS), plugin };
	});
	const outcomes: Record<string, Outcome> = {};
	let baselineDepth: number = FIRST_WAVE;
	for (const edit of ['first', 'second']) {
		// The two Invocations use the same draws at the same Attempt indexes when both run them.
		const fresh = Array.from({ length: CASES }, () =>
			Array.from({ length: DEFAULT_MAX_RUNS }, () => {
				const triggered = random() < EXPOSURE;
				return attemptOf(triggered, edit, triggered ? 0 : 1);
			}),
		);
		const digests = new Map([[EXCERPT, edit]]);
		const generations = history.map(({ plugin }) => {
			const { number } = chooseGeneration(plugin, {
				force: false,
				minimum: FIRST_WAVE,
				digests,
			});
			const existing = plugin.find(generation => generation.number === number);
			if (typeof existing !== 'undefined') return existing.attempts;

			const generation = new Generation(number);
			plugin.push(generation);
			return generation.attempts;
		});

		outcomes[`${edit} edit with Store reuse`] = runTrial({
			role: 'canary',
			cases: CASES,
			pin,
			draw(index, condition, attempt) {
				const chain = history[index];
				const generation = generations[index];
				if (typeof chain === 'undefined' || typeof generation === 'undefined') {
					throw new TypeError(`No Chain for Case \`${index}\`.`);
				}
				if (condition === 'baseline') {
					const stored = chain.baseline[attempt];
					if (typeof stored !== 'undefined') return { ...stored, reused: true };
					chain.baseline.push(PASS);
					return PASS;
				}

				const stored = generation[attempt];
				if (typeof stored !== 'undefined') return { ...stored.draw, reused: true };

				const current = freshAttempt(fresh, index, attempt);
				generation.push(current);
				return current.draw;
			},
		});
		const storedRuns = baselineDepth;
		const refreshed = runTrial({
			role: 'canary',
			cases: CASES,
			pin,
			draw(index, condition, attempt) {
				if (condition === 'baseline') {
					return attempt < storedRuns ? { ...PASS, reused: true } : PASS;
				}

				const { draw } = freshAttempt(fresh, index, attempt);
				return draw;
			},
		});
		baselineDepth = Math.max(baselineDepth, refreshed.runs);
		outcomes[`${edit} edit with fresh Plugin Runs`] = refreshed;
	}
	return outcomes;
}

function attemptOf(triggered: boolean, digest: string, score: number) {
	return {
		completed: true,
		observed: { whole: [], excerpts: triggered ? { [EXCERPT]: digest } : {} },
		draw: { status: 'completed', score, triggered },
	} satisfies Attempt;
}

function freshAttempt(attempts: readonly Attempt[][], index: number, attempt: number) {
	const drawn = attempts[index]?.[attempt];
	if (typeof drawn === 'undefined') {
		throw new TypeError(`No draw for Attempt \`${attempt}\` of Case \`${index}\`.`);
	}
	return drawn;
}

/** Eight equivalent edits share the Baseline Runs. Fresh Runs confirm the one with the highest lower bound. */
export function selectedEdit(random: Random) {
	const baseline = Array.from({ length: 12 }, () => new Map<number, Draw>());
	const candidates = Array.from({ length: 8 }, () =>
		runTrial({
			role: 'target',
			cases: baseline.length,
			draw(index, condition, attempt) {
				if (condition === 'plugin') {
					return { status: 'completed', score: random() < 0.5 ? 1 : 0 };
				}

				const chain = baseline[index];
				if (typeof chain === 'undefined') {
					throw new TypeError(`No Baseline Chain for Case \`${index}\`.`);
				}

				const stored = chain.get(attempt);
				if (typeof stored !== 'undefined') return { ...stored, reused: true };

				const drawn = { status: 'completed', score: random() < 0.5 ? 1 : 0 } as const;
				chain.set(attempt, drawn);
				return drawn;
			},
		}),
	);
	const [first, ...remaining] = candidates;
	if (typeof first === 'undefined') throw new TypeError('No candidate edit.');

	// Every Run completes, so each candidate has an interval.
	const best = remaining.reduce(
		(best, candidate) =>
			lowerBound(candidate.verdict.interval) > lowerBound(best.verdict.interval)
				? candidate
				: best,
		first,
	);
	return {
		'first edit': first,
		'best of 8 edits': { ...best, paid: candidates.reduce((sum, { paid }) => sum + paid, 0) },
		'fresh confirmation of best edit': runTrial({
			role: 'target',
			cases: baseline.length,
			draw: () => ({ status: 'completed', score: random() < 0.5 ? 1 : 0 }),
		}),
	};
}

function lowerBound(interval: Outcome['verdict']['interval']) {
	if (typeof interval === 'undefined') throw new TypeError('No interval for the candidate edit.');
	return interval.lower;
}
