/**
 * Simulates the waves of `full` on synthetic pass/fail runs and checks that the adaptive procedure
 * keeps the rate of false verdicts at or below 2.5%. It runs the real planner and the real verdict.
 * A simulated rate is itself an estimate, so the check fails only when the whole interval of the rate
 * lies above the bound.
 * Run it with `pnpm --filter @ascendo/core simulate`. It exits with 1 when a false-verdict rate is
 * above the bound.
 */
import { stdout } from 'node:process';

import { Command, InvalidArgumentError } from '@commander-js/extra-typings';
import { fsum } from 'd3-array';

import { CONDITIONS } from '#run/condition.ts';
import type { Role } from '#run/role.ts';
import {
	decide,
	DEFAULT_MAX_RUNS,
	FIRST_WAVE,
	hypothesisOf,
	judgeRoles,
	reasonOf,
	sizedCasesOf,
	tallyOf,
	wilson,
	type SizedCase,
	type SizedRun,
	type SizingReason,
	type Verdict,
} from '#run/score/index.ts';

const BOUND = 0.025;

/** The true pass rates of one case, in the baseline and with the plugin. */
interface Rates {
	readonly baseline: number;
	readonly plugin: number;
}

interface Scenario {
	readonly name: string;
	readonly role: Role;
	readonly cases: readonly Rates[];
	/** The verdict that would be false here. */
	readonly falseVerdict?: Verdict;
	/** The verdict that is correct here. */
	readonly correctVerdict?: Verdict;
}

interface Outcome {
	readonly verdict: Verdict;
	readonly runs: number;
	readonly reason: SizingReason;
}

const SCENARIOS: readonly Scenario[] = [
	{
		name: 'canary: plugin 0.90 against baseline 1.00, at the margin',
		role: 'canary',
		cases: twelve({ baseline: 1, plugin: 0.9 }),
		falseVerdict: 'SUSTAINED',
	},
	{
		name: 'canary: plugin 0.85 against baseline 1.00',
		role: 'canary',
		cases: twelve({ baseline: 1, plugin: 0.85 }),
		falseVerdict: 'SUSTAINED',
		correctVerdict: 'REGRESSED',
	},
	{
		name: 'canary: the plugin breaks 2 of 12 cases, at the margin',
		role: 'canary',
		cases: [
			...twelve({ baseline: 1, plugin: 1 }).slice(2),
			{ baseline: 1, plugin: 0.4 },
			{ baseline: 1, plugin: 0.4 },
		],
		falseVerdict: 'SUSTAINED',
	},
	{
		name: 'canary: both conditions 1.00',
		role: 'canary',
		cases: twelve({ baseline: 1, plugin: 1 }),
		correctVerdict: 'SUSTAINED',
	},
	{
		name: 'canary: both conditions 0.97',
		role: 'canary',
		cases: twelve({ baseline: 0.97, plugin: 0.97 }),
		correctVerdict: 'SUSTAINED',
	},
	{
		name: 'target: no effect on cases from 0.2 to 0.8',
		role: 'target',
		cases: spread({ low: 0.2, width: 0.6, gain: 0 }),
		falseVerdict: 'IMPROVED',
	},
	{
		name: 'target: a gain of 0.20 on cases from 0.2 to 0.6',
		role: 'target',
		cases: spread({ low: 0.2, width: 0.4, gain: 0.2 }),
		correctVerdict: 'IMPROVED',
	},
];

new Command('simulate')
	.description(
		'Run the waves and the verdict of core on synthetic suites, and exit with 1 when a false-verdict rate is significantly above 2.5%.',
	)
	.option(
		'--replications <count>',
		'The synthetic suites for each scenario.',
		parseCount,
		// At 2.5%, this many suites measure a rate to about ±0.2 points.
		20_000,
	)
	.action(({ replications }) => {
		const random = generator(20_261_202);
		let failed = false;
		for (const scenario of SCENARIOS) {
			const { name, falseVerdict, correctVerdict } = scenario;
			const outcomes = Array.from({ length: replications }, () => simulate(scenario, random));
			const lines = [name];
			if (typeof falseVerdict !== 'undefined') {
				const { lower, upper } = wilson({
					successes: countOf(outcomes, falseVerdict),
					runs: replications,
				});
				const over = lower > BOUND;
				failed ||= over;
				lines.push(
					`  false ${falseVerdict}: ${percent(countOf(outcomes, falseVerdict) / replications)} (${percent(lower)} to ${percent(upper)})${over ? ', above 2.5%' : ''}`,
				);
			}
			if (typeof correctVerdict !== 'undefined') {
				lines.push(
					`  correct ${correctVerdict}: ${percent(countOf(outcomes, correctVerdict) / replications)}`,
				);
			}
			const meanRuns = fsum(outcomes, ({ runs }) => runs) / outcomes.length;
			const reasons = Object.entries(Object.groupBy(outcomes, ({ reason }) => reason)).map(
				([reason, group]) => `${reason} ${percent(group.length / outcomes.length)}`,
			);
			lines.push(
				`  mean runs per case: ${meanRuns.toFixed(2)}`,
				`  stops: ${reasons.join(', ')}`,
				'',
			);
			stdout.write(`${lines.join('\n')}\n`);
		}
		if (failed) process.exitCode = 1;
	})
	.parse();

function parseCount(text: string) {
	const count = Number(text);
	if (Number.isSafeInteger(count) && count >= 1) return count;
	throw new InvalidArgumentError('It must be a positive integer.');
}

function twelve(rates: Rates) {
	return Array.from({ length: 12 }, () => rates);
}

interface Spread {
	readonly low: number;
	readonly width: number;
	readonly gain: number;
}

/** 12 cases whose baseline rates run evenly from `low` to `low + width`, with the plugin `gain` above. */
function spread({ low, width, gain }: Spread) {
	return Array.from({ length: 12 }, (_, index) => {
		const baseline = low + (width * index) / 11;
		return { baseline, plugin: baseline + gain } satisfies Rates;
	});
}

/** The minimal standard generator of Park and Miller, seeded so that every run draws the same runs. */
function generator(seed: number) {
	let state = seed;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

/**
 * Runs the two waves of one synthetic role, as `runWaves` does, then takes its verdict. Every run
 * completes, and the runs reach the planner through `sizedCasesOf`.
 */
function simulate({ role, cases }: Scenario, random: () => number) {
	const ids = cases.map((_, index) => String(index));
	const runs: SizedRun[] = [];
	drawWave(runs, cases, random, { first: 1, last: FIRST_WAVE });
	const decision = decide(sizedCasesOf(ids, runs), {
		runs: FIRST_WAVE,
		maxRuns: DEFAULT_MAX_RUNS,
	});
	if (decision.kind === 'wave') {
		drawWave(runs, cases, random, { first: FIRST_WAVE + 1, last: decision.runs });
	}

	const sized = sizedCasesOf(ids, runs);
	const planned = decision.kind === 'wave' ? decision.runs : FIRST_WAVE;
	const reason =
		decision.kind === 'wave'
			? reasonOf(sized, { runs: planned, maxRuns: DEFAULT_MAX_RUNS })
			: decision.reason;
	return { verdict: verdictOf(role, sized), runs: planned, reason } satisfies Outcome;
}

/** Draws the attempts `first` to `last` of every case in each condition into `runs`. */
function drawWave(
	runs: SizedRun[],
	cases: readonly Rates[],
	random: () => number,
	{ first, last }: { readonly first: number; readonly last: number },
) {
	for (const [index, rates] of cases.entries()) {
		for (const condition of CONDITIONS) {
			for (let attempt = first; attempt <= last; ++attempt) {
				const score = random() < rates[condition] ? 1 : 0;
				runs.push({ case: String(index), condition, status: 'completed', score });
			}
		}
	}
}

function verdictOf(role: Role, cases: readonly SizedCase[]) {
	const [verdict] = judgeRoles(
		cases.map(({ baseline, plugin }, index) => ({
			id: String(index),
			role,
			subject: tallyOf(plugin),
			reference: tallyOf(baseline),
		})),
		hypothesisOf,
	);
	// A role with a case always has a verdict, so a missing one is a broken invariant, not an outcome.
	if (typeof verdict === 'undefined') throw new TypeError(`The ${role} role has no verdict.`);
	return verdict.verdict;
}

function countOf(outcomes: readonly Outcome[], verdict: Verdict) {
	const { length } = outcomes.filter(outcome => outcome.verdict === verdict);
	return length;
}

function percent(value: number) {
	return `${(value * 100).toFixed(2)}%`;
}
