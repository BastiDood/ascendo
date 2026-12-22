/** Reproduce the branching Suite examples in the docs without changing calibration seeds. */
import { stdout } from 'node:process';

import type { PlannedTurn } from '#run/plan/index.ts';
import {
	hypothesisOf,
	judgeRole,
	NON_REGRESSION,
	type JudgedCase,
	type Tally,
} from '#run/score/index.ts';
import { FIRST_WAVE } from '#run/wave.ts';

import { simulatedRoots } from './simulate/recordings.ts';
import { runWaves } from './simulate/waves.ts';

const target = hypothesisOf('target');

class Branch {
	readonly id: string;
	readonly root: PlannedTurn;
	readonly plugin: number[] = [];
	readonly baseline: number[] = [];
	pluginRate = 0;
	baselineRate = 0;

	constructor(id: string, root: PlannedTurn) {
		this.id = id;
		this.root = root;
	}
}

pinRegression();

/** Compare the First Wave and the full plan against the same fixed Plugin Pin. */
function pinRegression() {
	class PinnedBranch extends Branch {
		readonly reference: Tally;

		constructor(id: string, root: PlannedTurn, index: number) {
			super(id, root);
			this.pluginRate = index % 2 === 0 ? 0.85 : 0.15;
			this.baselineRate = 1 - this.pluginRate;
			this.reference = { runs: 3, total: 3 * (this.pluginRate + 0.15) };
		}
	}

	const random = generator(82_981);
	const roots = simulatedRoots(Array.from({ length: 120 }, () => 2));
	const branches = roots
		.entries()
		.map(([id, root], index) => new PinnedBranch(id, root, index))
		.toArray();

	let full = 0;
	let first = 0;
	let total = 0;
	const trials = 10_000;
	for (let trial = 0; trial < trials; ++trial) {
		const { runs } = runWaves(branches.length, draw);
		total += runs;
		if (regressed()) ++full;
	}

	stdout.write(
		`Pin regressions: ${first}/${trials} after ${FIRST_WAVE} Runs, ${full}/${trials} after ${total / trials} mean planned Runs\n`,
	);

	function draw(from: number, to: number) {
		drawWave(branches, random, { from, to });
		if (to === FIRST_WAVE && regressed()) ++first;

		return branches;
	}

	function regressed() {
		const cases = branches.map(
			({ id, plugin, reference }) =>
				({
					id,
					role: 'target',
					subject: binaryTally(plugin),
					reference,
				}) satisfies JudgedCase,
		);

		const { verdict } = judgeRole('target', NON_REGRESSION, cases, roots);
		return verdict.verdict === 'REGRESSED';
	}
}

type Scenario = 'control' | 'opening' | 'reply' | 'early';

/** Separate seed offsets keep the draws for each layout stable when adding scenarios. */
class ScenarioParameters {
	readonly opening: number = 0.8;
	readonly reply: number = 0.8;
	readonly offset: number;

	constructor(scenario: Scenario) {
		switch (scenario) {
			case 'control':
				this.offset = 0;
				break;
			case 'opening':
				this.opening = 0.96;
				this.offset = 1;
				break;
			case 'reply':
			case 'early':
				this.reply = 0.96;
				this.offset = scenario === 'reply' ? 2 : 3;
				break;
		}
	}
}

for (const starts of [1, 8, 64, 128]) {
	onboarding(starts, 'control');
	onboarding(starts, 'opening');
	onboarding(starts, 'reply');
}

onboarding(64, 'early');

/** Draw each shared Turn once per Condition. A failed Turn spoils its entire subtree. */
function onboarding(starts: number, scenario: Scenario) {
	class RecordedTurn {
		readonly parent: RecordedTurn | undefined;
		plugin = false;
		baseline = false;

		constructor(parent: RecordedTurn | undefined) {
			this.parent = parent;
		}

		draw(random: () => number, opening: number) {
			const { parent } = this;
			if (typeof parent === 'undefined') {
				this.baseline = random() < 0.8;
				this.plugin = random() < opening;
			} else {
				this.baseline = random() < 0.99 && parent.baseline;
				this.plugin = random() < 0.99 && parent.plugin;
			}
		}
	}

	class OnboardingBranch extends Branch {
		readonly history: RecordedTurn;

		constructor(id: string, root: PlannedTurn, history: RecordedTurn) {
			super(id, root);
			this.history = history;
		}
	}

	const { opening, reply, offset } = new ScenarioParameters(scenario);
	const branches: OnboardingBranch[] = [];
	const turns: RecordedTurn[] = [];
	const choices = Math.log2(512 / starts);
	const roots = new Map<string, PlannedTurn>();

	for (let i = 0; i < starts; ++i) visit({}, void 0, 1);

	const random = generator(502_001 + starts * 101 + offset);
	let improved = 0;
	let ignored = 0;
	const trials = 2000;
	for (let trial = 0; trial < trials; ++trial) {
		for (const turn of turns) turn.draw(random, opening);

		for (const branch of branches) {
			branch.pluginRate = branch.history.plugin ? reply : 0;
			branch.baselineRate = branch.history.baseline ? 0.8 : 0;
		}

		runWaves(branches.length, (from, to) => {
			drawWave(branches, random, { from, to });
			return branches;
		});

		const cases = branches.map(
			({ id, plugin, baseline }) =>
				({
					id,
					role: 'target',
					subject: binaryTally(plugin),
					reference: binaryTally(baseline),
				}) satisfies JudgedCase,
		);

		const { verdict } = judgeRole('target', target, cases, roots);
		if (verdict.verdict === 'IMPROVED') ++improved;

		if (starts === 1 && scenario === 'control') {
			const { verdict } = judgeRole('target', target, cases);
			if (verdict.verdict === 'IMPROVED') ++ignored;
		}
	}

	stdout.write(
		`Starts ${starts}, Turns ${turns.length}, opening ${opening}, reply ${reply}: ${improved}/${trials} IMPROVED\n`,
	);

	if (starts === 1 && scenario === 'control') {
		stdout.write(`Ignoring ancestry: ${ignored}/${trials} IMPROVED\n`);
	}

	function visit(root: PlannedTurn, parent: RecordedTurn | undefined, depth: number) {
		const turn = new RecordedTurn(parent);
		turns.push(turn);

		if (depth === 10) {
			const id = String(branches.length);
			roots.set(id, root);
			branches.push(new OnboardingBranch(id, root, turn));
			return;
		}

		visit(root, turn, depth + 1);
		if (scenario === 'early' ? depth <= choices : depth >= 10 - choices) {
			visit(root, turn, depth + 1);
		}
	}
}

function generator(seed: number) {
	let state = seed;

	return () => {
		state = (1_664_525 * state + 1_013_904_223) % 2 ** 32;
		return state / 2 ** 32;
	};
}

/** Each plan uses the same First Wave draws. */
function drawWave(
	branches: readonly Branch[],
	random: () => number,
	{ from, to }: { from: number; to: number },
) {
	for (const { plugin, baseline, pluginRate, baselineRate } of branches) {
		plugin.length = from;
		baseline.length = from;

		while (plugin.length < to) {
			plugin.push(Number(random() < pluginRate));
			baseline.push(Number(random() < baselineRate));
		}
	}
}

/** Each draw is zero or one. Integer addition is exact for these small Waves. */
function binaryTally(scores: readonly number[]) {
	let total = 0;
	for (const score of scores) total += score;

	return { runs: scores.length, total } satisfies Tally;
}
