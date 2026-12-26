import type { Role } from '@ascendo/reporter';

import { scoreRun } from '#score/index.ts';

import { CONVERSATIONS } from './conversations.ts';
import { selectedEdit, successiveEdits } from './edits.ts';
import { runTrial, type Random, type Scenario } from './index.ts';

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
				cases: Array.from({ length: 18 }, (_, index) => ({ exposed: index === 0 })),
				draw({ exposed }, condition) {
					if (condition === 'baseline') return { status: 'completed', score: 1 };

					const triggered = exposed && random() < 0.1;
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
				cases: Array.from({ length: 18 }),
				pin: { total: 10, runs: 10 },
				draw: (_, condition) => ({
					status: 'completed',
					score: condition === 'baseline' || random() < 0.9 ? 1 : 0,
				}),
			}),
		}),
	},
	{
		name: 'Partial credit with a Grader with zeroOnFailure (mean scores 0.875 and 0.775 at the Canary margin)',
		falseVerdict: 'SUSTAINED',
		sample: random => ({
			full: runTrial({
				role: 'canary',
				cases: Array.from({ length: 18 }),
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
				cases: Array.from({ length: 12 }),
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
				cases: Array.from({ length: 18 }),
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
	...CONVERSATIONS,
];

function bernoulli(role: Role, rates: readonly Rates[]) {
	return (random: Random) => ({
		full: runTrial({
			role,
			cases: rates,
			draw: (own, condition) => ({
				status: 'completed',
				score: random() < own[condition] ? 1 : 0,
			}),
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
