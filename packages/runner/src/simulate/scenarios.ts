import type { Mode, Role } from '@ascendo/reporter';

import { DEFAULT_MAX_RUNS } from '#schedule/limits.ts';
import { scoreRun } from '#score/index.ts';

import { CONVERSATIONS } from './conversations.ts';
import { selectedEdit, successiveEdits } from './edits.ts';
import { runTrial, type Outcome, type Random, type Scenario } from './trial.ts';

interface Rates {
	readonly baseline: number;
	readonly plugin: number;
}

/** A User can raise `maxRuns`. More Attempts must not raise the rate of false Verdicts. */
const RAISED = 20;

/** 40 Cases that no draw tells apart. */
const UNIFORM = Array.from({ length: 40 }, () => null);

const PARTIAL_FAIL = [partialScore(0.5, 0.5), partialScore(0.5, 1)] as const;
const PARTIAL_PASS = [partialScore(1, 0.5), partialScore(1, 1)] as const;

/** The Grader with zeroOnFailure gates every score. Only four pairs can occur. */
function partialScore(required: number, optional: number) {
	const { score } = scoreRun(
		[required, optional].map((value, index) => ({
			kind: 'metric',
			rationale: '',
			id: String(index),
			zeroOnFailure: index === 0,
			value,
			weight: 1,
			reused: false,
		})),
	);
	return score;
}

const UNAVAILABLE = scoreRun([
	{
		kind: 'metric',
		rationale: '',
		id: 'consent',
		weight: 0,
		zeroOnFailure: true,
		value: null,
		reused: false,
	},
	{
		kind: 'metric',
		rationale: '',
		id: 'amount',
		weight: 1,
		zeroOnFailure: false,
		value: 1,
		reused: false,
	},
]);

export const SCENARIOS: readonly Scenario[] = [
	{
		name: 'Equal Targets with an Unavailable prerequisite check on 15% of Plugin Runs',
		falseVerdict: 'REGRESSED',
		sample: async random => ({
			full: await runTrial({
				role: 'target',
				cases: UNIFORM,
				draw: (_, condition) =>
					condition === 'plugin' && random() < 0.15 ? UNAVAILABLE : { score: 1 },
			}),
		}),
	},
	{
		name: 'Canary at the margin (40 Cases, Plugin 0.90, Baseline 1.00)',
		falseVerdict: 'SUSTAINED',
		sample: bernoulli('canary', same(40, { baseline: 1, plugin: 0.9 })),
	},
	{
		name: 'Canary at the margin (12 Cases, Plugin 0.90, Baseline 1.00)',
		falseVerdict: 'SUSTAINED',
		sample: bernoulli('canary', same(12, { baseline: 1, plugin: 0.9 })),
	},
	{
		name: 'Canary at the margin (4 of 40 Cases always fail with the Plugin)',
		falseVerdict: 'SUSTAINED',
		sample: bernoulli('canary', [
			...same(36, { baseline: 1, plugin: 1 }),
			...same(4, { baseline: 1, plugin: 0 }),
		]),
	},
	{
		name: 'No Canary effect (40 Cases, both Conditions 0.90)',
		falseVerdict: 'REGRESSED',
		sample: bernoulli('canary', same(40, { baseline: 0.9, plugin: 0.9 })),
	},
	{
		name: 'No Canary effect (40 Cases, both Conditions 0.99)',
		sample: bernoulli('canary', same(40, { baseline: 0.99, plugin: 0.99 })),
	},
	{
		name: 'Canary regression (8 of 40 Cases drop from 1.00 to 0.20)',
		sample: bernoulli('canary', [
			...same(32, { baseline: 1, plugin: 1 }),
			...same(8, { baseline: 1, plugin: 0.2 }),
		]),
	},
	{
		name: 'No Target effect (20 Cases, pass rates from 0.20 to 0.80)',
		falseVerdict: 'IMPROVED',
		sample: bernoulli('target', spread({ low: 0.2, width: 0.6, gain: 0 })),
	},
	{
		name: 'No Target effect (20 Cases, pass rates from 0.20 to 0.80)',
		falseVerdict: 'REGRESSED',
		sample: bernoulli('target', spread({ low: 0.2, width: 0.6, gain: 0 })),
	},
	{
		name: 'Target improvement (20 Cases, gain of 0.40 on Baselines from 0.10 to 0.40)',
		sample: bernoulli('target', spread({ low: 0.1, width: 0.3, gain: 0.4 })),
	},
	{
		name: 'Rare Trigger (one of 40 Canaries uses the failing skill in 10% of its Plugin Runs)',
		sample: async random => ({
			full: await runTrial({
				role: 'canary',
				cases: Array.from({ length: 40 }, (_, index) => ({ exposed: index === 0 })),
				draw({ exposed }, condition) {
					if (condition === 'baseline') return { score: 1 };

					const triggered = exposed && random() < 0.1;
					return { score: triggered ? 0 : 1, triggered };
				},
			}),
		}),
	},
	{
		name: 'Successive skill edits (40 Canaries, 12% of the Runs use the skill, it then fails)',
		sample: successiveEdits,
	},
	{
		name: 'Unchanged Plugin against a Pin (40 Canaries at 0.95, one pinned Attempt)',
		falseVerdict: 'REGRESSED',
		async sample(random) {
			const pinned = UNIFORM.map(() => (random() < 0.95 ? 1 : 0));
			return {
				full: await runTrial({
					role: 'canary',
					cases: pinned,
					pinOf: own => own,
					draw: () => ({ score: random() < 0.95 ? 1 : 0 }),
				}),
			};
		},
	},
	{
		name: 'Loss at the margin against a perfect Pin (40 Canaries at 0.90)',
		falseVerdict: 'SUSTAINED',
		sample: async random => ({
			full: await runTrial({
				role: 'canary',
				cases: UNIFORM,
				pinOf: () => 1,
				draw: () => ({ score: random() < 0.9 ? 1 : 0 }),
			}),
		}),
	},
	{
		name: 'Partial credit with a Grader with zeroOnFailure (mean scores 0.875 and 0.775 at the Canary margin)',
		falseVerdict: 'SUSTAINED',
		sample: async random => ({
			full: await runTrial({
				role: 'canary',
				cases: UNIFORM,
				draw(_, condition) {
					const pair =
						condition === 'plugin' && random() < 0.1 / 0.875
							? PARTIAL_FAIL
							: PARTIAL_PASS;
					return { score: pair[random() < 0.5 ? 0 : 1] };
				},
			}),
		}),
	},
	{
		name: 'Edit selection (no Target effect, 8 edits evaluated on the same Suite)',
		sample: selectedEdit,
	},
	...CONVERSATIONS,
	...[20, 529].map(count => ({
		name: `Repeatability (${count} independent Targets, Plugin 0.90, Baseline 0.40)`,
		sample: async (random: Random) => await repeatability(count, random),
	})),
];

function bernoulli(role: Role, rates: readonly Rates[]) {
	return async (random: Random) => {
		return {
			lite: await trial('lite', DEFAULT_MAX_RUNS),
			full: await trial('full', DEFAULT_MAX_RUNS),
			[`full, maxRuns: ${RAISED}`]: await trial('full', RAISED),
		};

		async function trial(mode: Mode, maxRuns: number) {
			return await runTrial({
				role,
				cases: rates,
				mode,
				maxRuns,
				draw: (own, condition) => ({ score: random() < own[condition] ? 1 : 0 }),
			});
		}
	};
}

/**
 * Both Modes see the same draws. In the control each Case always repeats its first Plugin
 * result. The expected Role mean stays the same while the source of variation changes.
 */
async function repeatability(count: number, random: Random) {
	const draws = Array.from({ length: count }, () =>
		Array.from({ length: DEFAULT_MAX_RUNS }, () => ({
			plugin: Number(random() < 0.9),
			baseline: Number(random() < 0.4),
		})),
	);
	const ids = draws.keys().toArray();
	return {
		lite: await trial('lite', 'independent'),
		full: await trial('full', 'independent'),
		'full, fixed Plugin result per Case': await trial('full', 'fixed'),
		'full, same pass count with rotating misses': await trial('full', 'rotating'),
	};

	async function trial(mode: Mode, pattern: 'fixed' | 'independent' | 'rotating') {
		const outcome = await runTrial({
			role: 'target',
			mode,
			cases: ids,
			draw(id, condition, attempt) {
				// Rotate the first column across Cases to keep the exact pass count in every Attempt.
				let source = id;
				let index = attempt - 1;
				if (condition === 'plugin' && pattern !== 'independent') {
					if (pattern === 'rotating') source = (id + index) % count;
					index = 0;
				}

				const pair = draws[source]?.[index];
				if (typeof pair === 'undefined') throw new RangeError('Missing Attempt.');
				return { score: pair[condition] };
			},
		});

		let score = 0;
		let mixed = 0;
		let belowTwoThirds = 0;
		let anyMiss = 0;
		for (const { subject } of outcome.members) {
			let passes = 0;
			for (const value of subject) if (value === 1) ++passes;

			const rate = passes / subject.length;
			score += rate;
			if (rate > 0 && rate < 1) ++mixed;
			if (rate < 2 / 3) ++belowTwoThirds;
			if (rate < 1) ++anyMiss;
		}

		const reliability = {
			score: score / count,
			mixed: mixed / count,
			belowTwoThirds: belowTwoThirds / count,
			anyMiss: anyMiss / count,
		};
		return { ...outcome, reliability } satisfies Outcome;
	}
}

function same(count: number, rates: Rates) {
	return Array.from({ length: count }, () => rates);
}

/** 20 Cases with evenly spaced Baseline pass rates. */
function spread({ low, width, gain }: Spread) {
	return Array.from({ length: 20 }, (_, index) => {
		const baseline = low + (width * index) / 19;
		return { baseline, plugin: baseline + gain } satisfies Rates;
	});
}

interface Spread {
	readonly low: number;
	readonly width: number;
	readonly gain: number;
}
