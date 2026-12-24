import { reusableSessions, type ReusableSession } from '#run/reuse.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#run/wave.ts';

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
		// The two Invocations use the same draws at the same Attempt indexes when both run them.
		const fresh = Array.from({ length: CASES }, () =>
			Array.from({ length: DEFAULT_MAX_RUNS }, () => {
				const triggered = random() < EXPOSURE;
				return attemptOf(triggered, edit, triggered ? 0 : 1);
			}),
		);
		const digests = new Map([[EXCERPT, edit]]);
		const counted = history.map(({ plugin }, index) => {
			const reused = reusableAfter(digests, plugin);
			let runs = reused;
			// A new Run that reads the edited body rules out the older ones.
			while (runs.length < FIRST_WAVE) {
				for (let missing = FIRST_WAVE - runs.length; missing > 0; --missing) {
					plugin.push(freshAttempt(index, own(edit, plugin), fresh));
				}
				runs = reusableAfter(digests, plugin);
			}
			return { reused: new Set(reused), runs };
		});

		outcomes[`${edit} edit with Store reuse`] = runTrial({
			role: 'canary',
			cases: CASES,
			pin,
			draw(index, condition, attempt) {
				const chain = history[index];
				const known = counted[index];
				if (typeof chain === 'undefined' || typeof known === 'undefined') {
					throw new TypeError(`No Chain for Case \`${index}\`.`);
				}
				if (condition === 'baseline') {
					const stored = chain.baseline[attempt];
					if (typeof stored !== 'undefined') return { ...stored, reused: true };
					chain.baseline.push(PASS);
					return PASS;
				}

				const stored = known.runs[attempt];
				if (typeof stored !== 'undefined') {
					return { ...stored.draw, reused: known.reused.has(stored) };
				}

				const current = freshAttempt(index, own(edit, chain.plugin), fresh);
				chain.plugin.push(current);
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

				const { draw } = freshAttempt(index, attempt, fresh);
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

let started = 0;

function attemptOf(triggered: boolean, digest: string, score: number) {
	const id = String(++started).padStart(12, '0');
	return {
		id,
		startedAt: id,
		completed: true,
		state: { [EXCERPT]: digest },
		observed: { whole: [], excerpts: triggered ? { [EXCERPT]: digest } : {} },
		draw: { status: 'completed', score, triggered },
	} satisfies Attempt;
}

function freshAttempt(index: number, attempt: number, attempts: readonly Attempt[][]) {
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
