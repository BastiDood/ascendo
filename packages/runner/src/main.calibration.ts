/** Runs the planner and Verdicts without a Harness or paid Runs. */
import { stdout } from 'node:process';

import { Command, InvalidArgumentError } from '@commander-js/extra-typings';

import { VERDICTS, wilson, type Verdict } from '#run/score/index.ts';

import type { Outcome } from './simulate/index.ts';
import { SCENARIOS } from './simulate/scenarios.ts';

const BOUND = 0.025;
/** Keep only the running totals for a series. Memory stays constant as replications increase. */
class Series {
	readonly verdicts = new Map<Verdict, number>();
	readonly stops = new Map<Outcome['reason'], number>();
	length = 0;
	finished = 0;
	errors = 0;
	estimates = 0;
	total = 0;
	excluded = 0;
	runs = 0;
	paid = 0;
	withoutTrigger?: number;

	add({ verdict, reason, finished, counted, runs, paid, triggered }: Outcome) {
		++this.length;
		const verdictCount = this.verdicts.get(verdict.verdict) ?? 0;
		this.verdicts.set(verdict.verdict, verdictCount + 1);
		const stopCount = this.stops.get(reason) ?? 0;
		this.stops.set(reason, stopCount + 1);
		this.finished += finished;
		this.errors += finished - counted;
		this.excluded += verdict.excluded.length;
		this.runs += runs;
		this.paid += paid;
		if (typeof verdict.measured !== 'undefined') {
			this.total += verdict.measured.estimate;
			++this.estimates;
		}
		if (typeof triggered !== 'undefined') {
			this.withoutTrigger ??= 0;
			this.withoutTrigger += Number(triggered === 0);
		}
	}
}

new Command('simulate:calibration')
	.description(
		'Run the planner and Verdicts on synthetic Suites. Exit with 1 when a calibration scenario exceeds the 2.5% false-Verdict bound.',
	)
	.option(
		'--replications <count>',
		'The synthetic Suites for each scenario with random outcomes.',
		parseCount,
		// At 2.5%, this many Suites measure a rate to about 0.2 percentage points.
		20_000,
	)
	.action(({ replications }) => {
		const random = generator(20_261_202);
		let failed = false;
		for (const { name, falseVerdict, sample, deterministic } of SCENARIOS) {
			const series = new Map<string, Series>();
			const trials = deterministic ? 1 : replications;
			for (let replication = 0; replication < trials; ++replication) {
				for (const [label, outcome] of Object.entries(sample(random))) {
					series.getOrInsertComputed(label, () => new Series()).add(outcome);
				}
			}

			const lines = [
				`${name} [${typeof falseVerdict === 'undefined' ? 'diagnostic' : 'calibration'}]`,
			];
			for (const [label, outcomes] of series) {
				if (label !== 'full') lines.push(`  ${label}`);
				if (typeof falseVerdict !== 'undefined') {
					const successes = outcomes.verdicts.get(falseVerdict) ?? 0;
					const { lower, upper } = wilson({ successes, runs: outcomes.length });
					const over = lower > BOUND;
					failed ||= over;
					lines.push(
						`    false ${falseVerdict}: ${percent(successes / outcomes.length)} (95% CI ${percent(lower)} to ${percent(upper)})${over ? ', above 2.5%' : ''}`,
					);
				}
				lines.push(...summaryOf(outcomes));
			}
			stdout.write(`${lines.join('\n')}\n\n`);
		}

		if (failed) process.exitCode = 1;
	})
	.parse();

function parseCount(text: string) {
	const count = Number(text);
	if (Number.isSafeInteger(count) && count >= 1) return count;
	throw new InvalidArgumentError('It must be a positive integer.');
}

/** The minimal standard generator of Park and Miller. */
function generator(seed: number) {
	let state = seed;
	return () => {
		state = (state * 48_271) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

function summaryOf({
	length,
	verdicts,
	stops,
	estimates,
	total,
	excluded,
	runs,
	paid,
	errors,
	finished,
	withoutTrigger,
}: Series) {
	const rates = VERDICTS.map(verdict => {
		const count = verdicts.get(verdict) ?? 0;
		return `${verdict} ${percent(count / length)}`;
	});
	const reasons = stops
		.entries()
		.map(([reason, count]) => `${reason} ${percent(count / length)}`)
		.toArray();
	const estimate = estimates > 0 ? (total / estimates).toFixed(3) : 'unavailable';
	const lines = [
		`    Verdicts: ${rates.join(', ')}`,
		`    Mean score difference: ${estimate}, mean excluded Cases: ${(excluded / length).toFixed(2)}`,
		`    Mean planned Runs per Case per Condition: ${(runs / length).toFixed(2)}, mean new Runs per Suite: ${(paid / length).toFixed(2)}, errored Runs: ${percent(errors / finished)}`,
		`    Stops: ${reasons.join(', ')}`,
	];
	if (typeof withoutTrigger !== 'undefined') {
		lines.push(
			`    Suites with no completed Run that reached the Trigger: ${percent(withoutTrigger / length)}`,
		);
	}
	return lines;
}

function percent(value: number) {
	return `${(value * 100).toFixed(2)}%`;
}
