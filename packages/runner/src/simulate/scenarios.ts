import type { PlannedTurn } from '#run/plan/index.ts';
import type { Role } from '#run/role.ts';
import { scoreRun } from '#run/score/index.ts';

import { selectedEdit, successiveEdits } from './edits.ts';
import { runTrial, type Random, type Scenario } from './index.ts';
import { recordingScenarios, simulatedRoots } from './recordings.ts';

interface Rates {
	readonly baseline: number;
	readonly plugin: number;
}

const PARTIAL_FAIL = [partialScore(0.5, 0.5), partialScore(0.5, 1)] as const;
const PARTIAL_PASS = [partialScore(1, 0.5), partialScore(1, 1)] as const;

/** The Grader with zeroOnFailure gates every score. Only four pairs can occur. */
function partialScore(required: number, optional: number) {
	const { score } = scoreRun([
		{
			kind: 'check',
			id: 'required',
			zeroOnFailure: true,
			score: required,
			value: required,
			weight: 1,
			reused: false,
		},
		{
			kind: 'check',
			id: 'optional',
			zeroOnFailure: false,
			score: optional,
			value: optional,
			weight: 1,
			reused: false,
		},
	]);
	return score;
}

const COVERAGE = [
	{
		name: 'Asymmetric Target gain (mean zero)',
		role: 'target',
		falseVerdict: 'IMPROVED',
		// A complete loss on one tenth of roots offsets a gain of 1/9 on the rest.
		rates: (random: Random) =>
			random() < 0.1 ? { baseline: 1, plugin: 0 } : { baseline: 0, plugin: 1 / 9 },
	},
	{
		name: 'Catastrophic Canary loss (mean 0.15)',
		role: 'canary',
		falseVerdict: 'SUSTAINED',
		rates: (random: Random) => ({ baseline: 1, plugin: random() < 0.15 ? 0 : 1 }),
	},
	{
		name: 'Independent Target Runs (gain 0.15)',
		role: 'target',
		rates: () => ({ baseline: 0.5, plugin: 0.65 }),
	},
] as const;

export const SCENARIOS: readonly Scenario[] = [
	{
		name: 'Canary at the margin (Plugin 0.90, Baseline 1.00)',
		falseVerdict: 'SUSTAINED',
		sample: bernoulli('canary', twelve({ baseline: 1, plugin: 0.9 })),
	},
	{
		name: 'Canary regression (Plugin 0.85, Baseline 1.00)',
		falseVerdict: 'SUSTAINED',
		sample: bernoulli('canary', twelve({ baseline: 1, plugin: 0.85 })),
	},
	{
		name: 'Canary at the margin (2 of 12 Cases drop from 1.00 to 0.40)',
		falseVerdict: 'SUSTAINED',
		sample: bernoulli('canary', [
			...twelve({ baseline: 1, plugin: 1 }).slice(2),
			{ baseline: 1, plugin: 0.4 },
			{ baseline: 1, plugin: 0.4 },
		]),
	},
	{
		name: 'No Canary effect (both Conditions 1.00)',
		deterministic: true,
		sample: bernoulli('canary', twelve({ baseline: 1, plugin: 1 })),
	},
	{
		name: 'No Canary effect (both Conditions 0.97)',
		sample: bernoulli('canary', twelve({ baseline: 0.97, plugin: 0.97 })),
	},
	{
		name: 'No Target effect (Case pass rates from 0.20 to 0.80)',
		falseVerdict: 'IMPROVED',
		sample: bernoulli('target', spread({ low: 0.2, width: 0.6, gain: 0 })),
	},
	{
		name: 'Target improvement (gain of 0.20 on Case Baselines from 0.20 to 0.60)',
		sample: bernoulli('target', spread({ low: 0.2, width: 0.4, gain: 0.2 })),
	},
	{
		name: 'Sparse regression (one of 18 Canaries always fails with the Plugin, mean loss 0.056)',
		deterministic: true,
		sample: bernoulli('canary', [
			{ baseline: 1, plugin: 0 },
			...Array.from({ length: 17 }, () => ({ baseline: 1, plugin: 1 })),
		]),
	},
	{
		name: 'Rare Trigger (one of 18 Canaries reaches the failing Excerpt on 10% of its Plugin Runs)',
		sample: random => ({
			full: runTrial({
				role: 'canary',
				cases: 18,
				draw(index, condition) {
					if (condition === 'baseline') return { status: 'completed', score: 1 };

					const triggered = index === 0 && random() < 0.1;
					return { status: 'completed', score: triggered ? 0 : 1, triggered };
				},
			}),
		}),
	},
	{
		name: 'Successive skill body edits (18 Canaries, 12% Trigger exposure, mean loss 0.12)',
		sample: successiveEdits,
	},
	{
		name: 'Unequal counts against a perfect Pin (10 pinned Runs per Case, mean loss 0.10)',
		falseVerdict: 'SUSTAINED',
		sample: random => ({
			full: runTrial({
				role: 'canary',
				cases: 18,
				pin: { total: 10, runs: 10 },
				draw: (_, condition) => ({
					status: 'completed',
					score: condition === 'baseline' || random() < 0.9 ? 1 : 0,
				}),
			}),
		}),
	},
	...recordingScenarios(),
	{
		name: 'Partial credit with a Grader with zeroOnFailure (mean scores 0.875 and 0.775 at the Canary margin)',
		falseVerdict: 'SUSTAINED',
		sample: random => ({
			full: runTrial({
				role: 'canary',
				cases: 18,
				draw(_, condition) {
					const pair =
						condition === 'plugin' && random() < 0.1 / 0.875
							? PARTIAL_FAIL
							: PARTIAL_PASS;
					const score = pair[random() < 0.5 ? 0 : 1];
					return { status: 'completed', score };
				},
			}),
		}),
	},
	{
		name: 'Independent errors (no Target effect, 20% of Runs error in each Condition)',
		falseVerdict: 'IMPROVED',
		sample: random => ({
			full: runTrial({
				role: 'target',
				cases: 12,
				draw: () => ({
					status: random() < 0.2 ? 'errored' : 'completed',
					score: random() < 0.5 ? 1 : 0,
				}),
			}),
		}),
	},
	{
		name: 'Selective errors (15% of Plugin Runs error with score 0, other Runs score 1)',
		sample: random => ({
			full: runTrial({
				role: 'canary',
				cases: 18,
				draw: (_, condition) =>
					condition === 'plugin' && random() < 0.15
						? { status: 'errored', score: 0 }
						: { status: 'completed', score: 1 },
			}),
		}),
	},
	{
		name: 'Edit selection (no Target effect, 8 edits evaluated on the same Suite)',
		sample: selectedEdit,
	},
	...coverageScenarios(),
];

/** Keep the Case count and the number of first Turns fixed as the largest branch grows. */
function* coverageScenarios() {
	for (const sizes of [
		[2, 2, 2, 2, 2, 2, 2, 2, 2],
		[10, 1, 1, 1, 1, 1, 1, 1, 1],
	]) {
		const roots = simulatedRoots(sizes);
		const layout = `18 Cases, 9 roots, largest ${Math.max(...sizes)}`;
		for (const { name, role, rates, ...calibration } of COVERAGE) {
			yield {
				name: `${name} (${layout})`,
				...calibration,
				sample(random) {
					const cases = sizes.flatMap(size => {
						const rate = rates(random);
						return Array.from({ length: size }, () => rate);
					});
					return bernoulli(role, cases, roots)(random);
				},
			} satisfies Scenario;
		}
	}
}

function bernoulli(role: Role, rates: readonly Rates[], roots?: ReadonlyMap<string, PlannedTurn>) {
	return (random: Random) => ({
		full: runTrial({
			role,
			cases: rates.length,
			roots,
			draw(index, condition) {
				const own = rates[index];
				if (typeof own === 'undefined') {
					throw new TypeError(`No rates for Case \`${index}\`.`);
				}
				return { status: 'completed', score: random() < own[condition] ? 1 : 0 };
			},
		}),
	});
}

function twelve(rates: Rates) {
	return Array.from({ length: 12 }, () => rates);
}

/** 12 Cases with evenly spaced Baseline pass rates. */
function spread({ low, width, gain }: Spread) {
	return Array.from({ length: 12 }, (_, index) => {
		const baseline = low + (width * index) / 11;
		return { baseline, plugin: baseline + gain } satisfies Rates;
	});
}

interface Spread {
	readonly low: number;
	readonly width: number;
	readonly gain: number;
}
