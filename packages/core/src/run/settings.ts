import type { Config, RunSettings } from '#index.ts';

import type { JudgeFrontMatter } from './parse.ts';

const DEFAULT_RUNS = 3;
const DEFAULT_VOTES = 1;
const PASS_THRESHOLD = 1;

export function resolveSettings({ models: { run, mock, judge }, runs, ablation }: Config) {
	return {
		runs: runs ?? DEFAULT_RUNS,
		ablation: ablation ?? false,
		threshold: PASS_THRESHOLD,
		run,
		mock: { ...run, ...mock },
		judge: { ...run, ...judge },
	};
}

export type Settings = ReturnType<typeof resolveSettings>;

export function resolveJudge(
	judge: RunSettings,
	{ votes, weight, required, ...model }: JudgeFrontMatter,
) {
	return { settings: { ...judge, ...model }, votes: votes ?? DEFAULT_VOTES };
}
