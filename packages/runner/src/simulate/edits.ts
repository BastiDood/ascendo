import { reusableSessions, type ReusableSession } from '#reuse/index.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#score/wave.ts';

import { runTrial, type Draw, type Outcome, type Random } from './index.ts';

const CASES = 18;
const EXCERPT = 'example:body:skills/example/SKILL.md';
const EXPOSURE = 0.12;
const PASS = { status: 'completed', score: 1 } satisfies Draw;

interface Attempt extends ReusableSession {
	readonly draw: Draw;
}

/** One full Invocation against the original perfect Pin. Each edit changes only this skill body. */
export function successiveEdits(random: Random) {
	const pin = { runs: FIRST_WAVE, total: FIRST_WAVE };
	const history = Array.from({ length: CASES }, () => {
		const attempts = Array.from({ length: FIRST_WAVE }, () =>
			attemptOf(random() < EXPOSURE, 'original', 1),
		);
		const plugin: Attempt[] = attempts;
		return { baseline: Array.from({ length: FIRST_WAVE }, () => PASS), plugin };
	});
	const outcomes: Record<string, Outcome> = {};
	let baselineDepth: number = FIRST_WAVE;
	for (const edit of ['first', 'second']) {
		const digests = new Map([[EXCERPT, edit]]);
		const cases = history.map(({ baseline, plugin }) => {
			// The two Invocations use the same draws at the same Attempt indexes when both run them.
			const fresh = Array.from({ length: DEFAULT_MAX_RUNS }, () => {
				const triggered = random() < EXPOSURE;
				return attemptOf(triggered, edit, triggered ? 0 : 1);
			});
			const reused = reusableAfter(digests, plugin);
			let runs = reused;
			// A new Run that reads the edited body rules out the older ones.
			while (runs.length < FIRST_WAVE) {
				for (let missing = FIRST_WAVE - runs.length; missing > 0; --missing) {
					plugin.push(freshAttempt(own(edit, plugin), fresh));
				}
				runs = reusableAfter(digests, plugin);
			}
			return { baseline, plugin, fresh, reused: new Set(reused), runs };
		});

		outcomes[`${edit} edit with Store reuse`] = runTrial({
			role: 'canary',
			cases,
			pin,
			draw({ baseline, plugin, fresh, reused, runs }, condition, attempt) {
				if (condition === 'baseline') {
					const stored = baseline[attempt];
					if (typeof stored !== 'undefined') return { ...stored, reused: true };
					baseline.push(PASS);
					return PASS;
				}

				const stored = runs[attempt];
				if (typeof stored !== 'undefined') {
					return { ...stored.draw, reused: reused.has(stored) };
				}

				const current = freshAttempt(own(edit, plugin), fresh);
				plugin.push(current);
				return current.draw;
			},
		});
		const storedRuns = baselineDepth;
		const refreshed = runTrial({
			role: 'canary',
			cases,
			pin,
			draw({ fresh }, condition, attempt) {
				if (condition === 'baseline') {
					return attempt < storedRuns ? { ...PASS, reused: true } : PASS;
				}

				const { draw } = freshAttempt(attempt, fresh);
				return draw;
			},
		});
		baselineDepth = Math.max(baselineDepth, refreshed.runs);
		outcomes[`${edit} edit with fresh Plugin Runs`] = refreshed;
	}
	return outcomes;
}

function reusableAfter(digests: ReadonlyMap<string, string>, sessions: readonly Attempt[]) {
	return reusableSessions({ sessions, reached: new Set<string>(), broken: [] }, digests);
}

/** The Attempts that ran after the edit. */
function own(edit: string, attempts: readonly Attempt[]) {
	const { length } = attempts.filter(({ state }) => state[EXCERPT] === edit);
	return length;
}

function attemptOf(triggered: boolean, digest: string, score: number) {
	return {
		// Neither the reuse rule nor the simulation reads them.
		id: '',
		startedAt: '',
		completed: true,
		state: { [EXCERPT]: digest },
		observed: triggered ? { [EXCERPT]: digest } : {},
		draw: { status: 'completed', score, triggered },
	} satisfies Attempt;
}

function freshAttempt(attempt: number, attempts: readonly Attempt[]) {
	const drawn = attempts[attempt];
	if (typeof drawn === 'undefined') {
		throw new TypeError(`No draw for Attempt \`${attempt}\`.`);
	}
	return drawn;
}

/** Eight equivalent edits share the Baseline Runs. Fresh Runs confirm the one with the highest lower bound. */
export function selectedEdit(random: Random) {
	const baseline = Array.from({ length: 12 }, () => new Map<number, Draw>());
	const candidates = Array.from({ length: 8 }, () =>
		runTrial({
			role: 'target',
			cases: baseline,
			draw(chain, condition, attempt) {
				if (condition === 'plugin') {
					return { status: 'completed', score: random() < 0.5 ? 1 : 0 };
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

	// Every Run completes. Each candidate thus has a measurement.
	const best = remaining.reduce(
		(best, candidate) =>
			lowerBound(candidate.verdict) > lowerBound(best.verdict) ? candidate : best,
		first,
	);
	return {
		'first edit': first,
		'best of 8 edits': { ...best, paid: candidates.reduce((sum, { paid }) => sum + paid, 0) },
		'fresh confirmation of best edit': runTrial({
			role: 'target',
			cases: baseline,
			draw: () => ({ status: 'completed', score: random() < 0.5 ? 1 : 0 }),
		}),
	};
}

function lowerBound({ measured }: Outcome['verdict']) {
	if (typeof measured === 'undefined') {
		throw new TypeError('No measurement for the candidate edit.');
	}
	return measured.interval.lower;
}
