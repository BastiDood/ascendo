import { reusableSessions, type ReusableSession } from '#reuse/index.ts';
import { DEFAULT_MAX_RUNS } from '#schedule/limits.ts';
import { judgeAgainstBaseline } from '#score/index.ts';

import { runTrial, type Draw, type Outcome, type Random } from './trial.ts';

const CASES = 40;
const SKILL = 'example:skill:skills/example/';
const EXPOSURE = 0.12;

interface Attempt extends ReusableSession {
	readonly draw: Draw;
}

/**
 * Two edits of a skill that a Case uses in some of its Runs only. The second one breaks it. A Case is
 * reused while none of its stored Runs used the skill.
 */
export async function successiveEdits(random: Random) {
	const history = Array.from({ length: CASES }, () => {
		const attempts: Attempt[] = [attemptOf(random() < EXPOSURE, 'original', 1)];
		return attempts;
	});
	const outcomes: Record<string, Outcome> = {};
	for (const edit of ['first', 'second']) {
		const digests = new Map([[SKILL, edit]]);
		// oxlint-disable-next-line no-await-in-loop -- the second edit reuses what the first one stored
		outcomes[`${edit} edit with Store reuse`] = await runTrial({
			role: 'canary',
			cases: history,
			draw(attempts, condition, attempt) {
				if (condition === 'baseline') return { score: 1 };

				const chain = { sessions: attempts, reached: new Set<string>(), broken: [] };
				const reusable = reusableSessions(chain, digests);
				const stored = reusable[attempt - 1];
				if (typeof stored !== 'undefined') return { ...stored.draw, reused: true };

				const used = random() < EXPOSURE;
				const fresh = attemptOf(used, edit, used ? 0 : 1);
				attempts.push(fresh);
				return fresh.draw;
			},
		});
	}
	outcomes['fresh Plugin Runs'] = await runTrial({
		role: 'canary',
		cases: history,
		draw(_, condition) {
			const used = condition === 'plugin' && random() < EXPOSURE;
			return { score: used ? 0 : 1 };
		},
	});
	return outcomes;
}

function attemptOf(used: boolean, digest: string, score: number) {
	return {
		// Neither the reuse rule nor the simulation reads them.
		id: '',
		startedAt: '',
		completed: true,
		state: { [SKILL]: digest },
		observed: used ? { [SKILL]: digest } : {},
		draw: { score, triggered: used },
	} satisfies Attempt;
}

/** Eight equivalent edits share the Baseline Runs. Fresh Runs confirm the one with the highest lower bound. */
export async function selectedEdit(random: Random) {
	const baseline = Array.from({ length: 20 }, () =>
		Array.from({ length: DEFAULT_MAX_RUNS }, () => (random() < 0.5 ? 1 : 0)),
	);
	const first = await trial();
	let best = { edit: first, bound: lowerBound(first) };
	for (let left = 7; left > 0; --left) {
		// oxlint-disable-next-line no-await-in-loop -- the draws share one random sequence
		const candidate = await trial();
		const bound = lowerBound(candidate);
		if (bound > best.bound) best = { edit: candidate, bound };
	}
	return {
		'first edit': first,
		'best of 8 edits': best.edit,
		'fresh confirmation of best edit': await runTrial({
			role: 'target',
			cases: baseline,
			draw: () => ({ score: random() < 0.5 ? 1 : 0 }),
		}),
	};

	async function trial() {
		return await runTrial({
			role: 'target',
			cases: baseline,
			draw: (scores, condition, attempt) =>
				condition === 'plugin'
					? { score: random() < 0.5 ? 1 : 0 }
					: { score: scores[attempt - 1] ?? 0, reused: true },
		});
	}
}

function lowerBound({ members }: Pick<Outcome, 'members'>) {
	const { measured } = judgeAgainstBaseline('target', members);
	if (typeof measured === 'undefined') {
		throw new TypeError('No measurement for the candidate edit.');
	}
	return measured.interval.lower;
}
