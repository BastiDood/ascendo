import { fsum } from 'd3-array';

import {
	detectable,
	pairedHalfWidth,
	unionOf,
	verdictOf,
	type RoleVerdict,
} from '#run/score/index.ts';

import { runTrial, type Outcome, type Random, type Scenario } from './index.ts';

interface Layout {
	readonly name: string;
	/** The number of Cases per Turn under each root Turn. */
	readonly roots: readonly (readonly number[])[];
	readonly spread: number;
	readonly errorRate: number;
}

const pairs = Array.from({ length: 9 }, () => [2]);
const layouts: readonly Layout[] = [
	{
		name: '18 independent Recordings',
		roots: Array.from({ length: 18 }, () => [1]),
		spread: 0.35,
		errorRate: 0,
	},
	{
		name: '3 Recordings of 6 Cases each',
		roots: [[6], [6], [6]],
		spread: 0.35,
		errorRate: 0,
	},
	{ name: '9 Recordings of 2 Cases each', roots: pairs, spread: 0.2, errorRate: 0 },
	{
		name: '1 Recording of 10 Cases and 8 Recordings of 1 Case each',
		roots: [[10], [1], [1], [1], [1], [1], [1], [1], [1]],
		spread: 0.2,
		errorRate: 0,
	},
	{
		name: '9 Recordings of 2 Cases each with 15% independent Run errors',
		roots: pairs,
		spread: 0.2,
		errorRate: 0.15,
	},
	{
		name: '6 root Turns each shared by 2 child Turns of 1 and 2 Cases',
		roots: Array.from({ length: 6 }, () => [1, 2]),
		spread: 0.2,
		errorRate: 0,
	},
];

export function* recordingScenarios() {
	for (const layout of layouts) {
		const roots: number[] = [];
		const turns: number[] = [];
		let turn = 0;
		for (const [root, children] of layout.roots.entries()) {
			for (const size of children) {
				for (let index = 0; index < size; ++index) {
					roots.push(root);
					turns.push(turn);
				}
				++turn;
			}
		}
		const nested = turn > layout.roots.length;
		for (const gain of [0, 0.15]) {
			yield {
				name: `Shared Recordings (${layout.name}, Target gain ${gain}, root pass rates 0.50 +/- ${layout.spread})`,
				sample(random) {
					const trial = recordingTrial(random, layout, gain);
					const results = {
						'by Case': trial,
						'same Runs by root Turn': groupedTrial(trial, roots),
					};
					return nested
						? { ...results, 'same Runs by immediate Turn': groupedTrial(trial, turns) }
						: results;
				},
			} satisfies Scenario;
		}
	}
}

/** Each Condition draws its own Recording. Child Turns inherit the root rate plus a small shift. */
function recordingTrial(random: Random, { roots, spread, errorRate }: Layout, gain: number) {
	const rates = roots.flatMap(children => {
		const baseline = 0.5 + (random() < 0.5 ? -spread : spread);
		const plugin = 0.5 + gain + (random() < 0.5 ? -spread : spread);
		return children.flatMap(size => {
			const own =
				children.length === 1
					? { baseline, plugin }
					: {
							baseline: baseline + (random() < 0.5 ? -0.05 : 0.05),
							plugin: plugin + (random() < 0.5 ? -0.05 : 0.05),
						};
			return Array.from({ length: size }, () => own);
		});
	});
	return runTrial({
		role: 'target',
		cases: rates.length,
		draw(index, condition) {
			const own = rates[index];
			if (typeof own === 'undefined') throw new TypeError(`No Recording for Case ${index}.`);
			return {
				status: errorRate > 0 && random() < errorRate ? 'errored' : 'completed',
				score: random() < own[condition] ? 1 : 0,
			};
		},
	});
}

/** Only the paired interval changes. Every counted Case retains its original weight. */
export function groupedTrial(trial: Outcome, groups: readonly number[]): Outcome {
	const { counted, evidence, verdict } = trial;
	if (typeof evidence === 'undefined') return trial;
	const { estimate, differences, pooled } = evidence;
	const residuals = new Map<number, number>();
	for (const [index, { id }] of counted.entries()) {
		const group = groups[Number(id)];
		const difference = differences[index];
		if (typeof group === 'undefined' || typeof difference === 'undefined') {
			throw new TypeError(`Missing Turn or score for Case ${id}.`);
		}
		residuals.set(group, (residuals.get(group) ?? 0) + (difference - estimate));
	}
	const { size } = residuals;
	// One root Turn gives no information about the spread across root Turns.
	if (size < 2) {
		const { interval: _, detectable: __, ...rest } = verdict;
		return { ...trial, verdict: { ...rest, verdict: 'INCONCLUSIVE' } };
	}
	// Scale each residual sum by G/N. The squared standard error is then
	// G/(G-1) times the sum of squared residual sums divided by N^2.
	const spread =
		((size / counted.length) ** 2 * fsum(residuals.values(), sum => sum ** 2)) / (size - 1);
	const half = pairedHalfWidth(spread, size);

	const union = unionOf(pooled, { lower: estimate - half, upper: estimate + half });
	const interval = { lower: Math.max(-1, union.lower), upper: Math.min(1, union.upper) };
	return {
		...trial,
		verdict: {
			...verdict,
			interval,
			verdict: verdictOf(verdict, interval),
			detectable: detectable(union, estimate),
		} satisfies RoleVerdict,
	};
}
