/** Runs the Scheduler and the Verdicts without a Harness or paid Runs. */
import { stdout } from 'node:process';

import { VERDICTS, type Verdict } from '@ascendo/reporter';
import { Command, InvalidArgumentError } from '@commander-js/extra-typings';

import { wilson } from '#score/index.ts';

import { SCENARIOS } from './scenarios.ts';
import type { Outcome } from './trial.ts';

const BOUND = 0.025;
/** Keep only the running totals for a series. Memory stays constant as replications increase. */
class Series {
	readonly verdicts = new Map<Verdict, number>();
	length = 0;
	attempts = 0;
	paid = 0;
	withoutTrigger?: number;
	first = 0;
	reliability?: { score: number; mixed: number; belowTwoThirds: number; anyMiss: number };

	add({ decision: { verdict, attempts }, paid, triggers, reliability }: Outcome) {
		++this.length;
		const count = this.verdicts.get(verdict) ?? 0;
		this.verdicts.set(verdict, count + 1);
		this.attempts += attempts;
		this.paid += paid;
		if (attempts === 1) ++this.first;
		if (typeof reliability !== 'undefined') {
			this.reliability ??= { score: 0, mixed: 0, belowTwoThirds: 0, anyMiss: 0 };
			this.reliability.score += reliability.score;
			this.reliability.mixed += reliability.mixed;
			this.reliability.belowTwoThirds += reliability.belowTwoThirds;
			this.reliability.anyMiss += reliability.anyMiss;
		}
		if (typeof triggers !== 'undefined') {
			this.withoutTrigger ??= 0;
			this.withoutTrigger += Number(triggers === 0);
		}
	}
}

await new Command('simulate:calibration')
	.description(
		'Run the Scheduler and Verdicts on synthetic Suites. Exit with 1 when a calibration scenario exceeds the 2.5% false-Verdict bound.',
	)
	.option(
		'--replications <count>',
		'The synthetic Suites for each scenario with random outcomes.',
		parseCount,
		// At 2.5%, this many Suites measure a rate to about 0.7 percentage points in a minute.
		2000,
	)
	.action(async ({ replications }) => {
		const random = generator(20_261_202);
		let failed = false;
		for (const { name, falseVerdict, sample } of SCENARIOS) {
			const series = new Map<string, Series>();
			for (let replication = 0; replication < replications; ++replication) {
				// oxlint-disable-next-line no-await-in-loop -- the draws share one random sequence
				for (const [label, outcome] of Object.entries(await sample(random))) {
					series.getOrInsertComputed(label, () => new Series()).add(outcome);
				}
			}

			const lines = [
				`${name} [${typeof falseVerdict === 'undefined' ? 'diagnostic' : 'calibration'}]`,
			];
			for (const [label, outcomes] of series) {
				lines.push(`  ${label}`);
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
	.parseAsync();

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
	attempts,
	paid,
	first,
	reliability,
	withoutTrigger,
}: Series) {
	const rates = VERDICTS.map(verdict => {
		const count = verdicts.get(verdict) ?? 0;
		return `${verdict} ${percent(count / length)}`;
	});
	const lines = [
		`    Verdicts: ${rates.join(', ')}`,
		`    Mean Attempts of the Verdict: ${(attempts / length).toFixed(2)}, one Attempt: ${percent(first / length)}, mean new Runs per Suite: ${(paid / length).toFixed(1)}`,
	];
	if (typeof reliability !== 'undefined') {
		const { score, mixed, belowTwoThirds, anyMiss } = reliability;
		lines.push(
			`    Mean Plugin score: ${percent(score / length)}, Cases with both passes and misses: ${percent(mixed / length)}`,
			`    Cases below a Plugin pass rate of 2/3: ${percent(belowTwoThirds / length)}, below 100%: ${percent(anyMiss / length)}`,
		);
	}
	if (typeof withoutTrigger !== 'undefined') {
		lines.push(
			`    Suites with no Run that used the skill: ${percent(withoutTrigger / length)}`,
		);
	}
	return lines;
}

function percent(value: number) {
	return `${(value * 100).toFixed(2)}%`;
}
