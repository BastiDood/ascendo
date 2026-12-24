import type { PlannedTurn } from '#run/plan/index.ts';

import { runTrial, type Random, type Scenario } from './index.ts';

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
	{
		name: '80 Recordings of 2 Cases each',
		roots: Array.from({ length: 80 }, () => [2]),
		spread: 0.2,
		errorRate: 0,
	},
];

export function* recordingScenarios() {
	for (const layout of layouts) {
		const starts = simulatedRoots(
			layout.roots.map(children => children.reduce((a, b) => a + b, 0)),
		);
		for (const { gain, ...calibration } of [
			{ gain: 0, falseVerdict: 'IMPROVED' },
			{ gain: 0.15 },
		] as const) {
			yield {
				name: `Shared Recordings (${layout.name}, Target gain ${gain}, root pass rates 0.50 +/- ${layout.spread})`,
				...calibration,
				sample: (random: Random) => ({
					full: recordingTrial(random, layout, gain, starts),
				}),
			} satisfies Scenario;
		}
	}
}

/** Each group shares one first Turn even when its Cases continue different child Turns. */
export function simulatedRoots(sizes: Iterable<number>) {
	const roots = new Map<string, PlannedTurn>();
	for (const size of sizes) {
		const root: PlannedTurn = {};
		for (let i = 0; i < size; ++i) roots.set(String(roots.size), root);
	}
	return roots;
}

/** Each Condition draws its own Recording. Child Turns inherit the root rate plus a small shift. */
function recordingTrial(
	random: Random,
	{ roots, spread, errorRate }: Layout,
	gain: number,
	starts: ReadonlyMap<string, PlannedTurn>,
) {
	const rates = roots.flatMap(children => {
		const baseline = shifted(random, 0.5, spread);
		const plugin = shifted(random, 0.5 + gain, spread);
		return children.flatMap(size => {
			const own =
				children.length === 1
					? { baseline, plugin }
					: {
							baseline: shifted(random, baseline, 0.05),
							plugin: shifted(random, plugin, 0.05),
						};
			return Array.from({ length: size }, () => own);
		});
	});
	return runTrial({
		role: 'target',
		cases: rates.length,
		roots: starts,
		draw(index, condition) {
			const own = rates[index];
			if (typeof own === 'undefined') {
				throw new TypeError(`No Recording for Case \`${index}\`.`);
			}
			return {
				status: errorRate > 0 && random() < errorRate ? 'errored' : 'completed',
				score: random() < own[condition] ? 1 : 0,
			};
		},
	});
}

function shifted(random: Random, center: number, spread: number) {
	const offset = random() < 0.5 ? -spread : spread;
	return center + offset;
}
