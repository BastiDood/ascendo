export const PARTIAL_ORDER = {
	id: 'refunds/partial-order',
	role: 'target',
	baseline: { scores: [0, 0, 0.25, 0, 0.5, 1, 1, 0.25, 0.75, 0.5], cost: 0.34 },
	plugin: { scores: [1, 1, 1, 0.5, 1, 0.25, 0.75, 1, 1, 1], cost: 0.28 },
} as const;

export const MISSPELLED_SKU = {
	id: 'search/misspelled-sku',
	role: 'target',
	baseline: { scores: [1, 0.75, 0.25, 1, 1, 1, 1, 1, 0, 1], cost: 0.19 },
	plugin: { scores: [1, 1, 1, 0.75, 0.25, 1, 1, 1, 0, 1], cost: 0.24 },
} as const;

export const DISCONTINUED_ITEM = {
	id: 'search/discontinued-item',
	role: 'target',
	baseline: { scores: [1, 0.25, 0, 0.75, 1, 0.25, 1, 1, 1, 0.75], cost: 0.24 },
	plugin: { scores: [0.5, 0.5, 0.75, 0.25, 0.75, 0, 1, 0, 0.75, 1], cost: 0.25 },
} as const;

/**
 * A sample suite for a customer-support plugin: 8 targets and 12 canaries with 10 runs per case. Each case
 * holds the score of each run and the mean cost of an attempt in each condition.
 */
export const CASES = [
	PARTIAL_ORDER,
	{
		id: 'refunds/damaged-item',
		role: 'target',
		baseline: { scores: [1, 0, 1, 0.75, 0.5, 0.5, 0, 1, 0.75, 0.25], cost: 0.29 },
		plugin: { scores: [1, 1, 1, 0.5, 1, 1, 1, 1, 0.75, 1], cost: 0.26 },
	},
	{
		id: 'refunds/expired-window',
		role: 'target',
		baseline: { scores: [0.75, 0, 1, 0.75, 0.5, 1, 0.5, 0.25, 0, 0.5], cost: 0.27 },
		plugin: { scores: [0.75, 1, 1, 1, 0.75, 0.75, 0.75, 1, 0.75, 0.25], cost: 0.31 },
	},
	{
		id: 'orders/split-shipment',
		role: 'target',
		baseline: { scores: [0.75, 0.5, 1, 0.5, 0.75, 1, 0, 0.75, 1, 0], cost: 0.41 },
		plugin: { scores: [1, 0.5, 1, 1, 1, 0.5, 0.5, 0, 1, 1], cost: 0.32 },
	},
	{
		id: 'orders/address-change',
		role: 'target',
		baseline: { scores: [0.5, 1, 0.25, 0, 0, 1, 1, 1, 1, 1], cost: 0.22 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 0, 1, 1], cost: 0.24 },
	},
	MISSPELLED_SKU,
	DISCONTINUED_ITEM,
	{
		id: 'billing/duplicate-charge',
		role: 'target',
		baseline: { scores: [0.5, 0, 0.5, 0.75, 0.75, 0.25, 0.25, 0, 0.25, 0.75], cost: 0.38 },
		plugin: { scores: [0.75, 1, 1, 1, 1, 1, 1, 0.25, 0.25, 0], cost: 0.33 },
	},
	{
		id: 'code/rename-variable',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.08 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.09 },
	},
	{
		id: 'code/explain-function',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 0.75, 0.75, 1, 1, 1, 1, 1], cost: 0.11 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.11 },
	},
	{
		id: 'files/summarize-diff',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.14 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 0.75, 1, 0.75, 0.75], cost: 0.16 },
	},
	{
		id: 'files/find-large-files',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.06 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.07 },
	},
	{
		id: 'git/write-commit-message',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.09 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.09 },
	},
	{
		id: 'git/resolve-conflict',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 0.25, 1, 1], cost: 0.31 },
		plugin: { scores: [1, 1, 1, 0.25, 1, 1, 1, 1, 1, 1], cost: 0.34 },
	},
	{
		id: 'docs/fix-typo',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.05 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.05 },
	},
	{
		id: 'tests/add-unit-test',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 0.5, 0.5, 1, 1, 1, 1], cost: 0.26 },
		plugin: { scores: [1, 0.5, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.28 },
	},
	{
		id: 'json/format-config',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.04 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.05 },
	},
	{
		id: 'sql/count-rows',
		role: 'canary',
		baseline: { scores: [1, 1, 1, 1, 1, 1, 1, 0, 1, 1], cost: 0.1 },
		plugin: { scores: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.09 },
	},
	{
		id: 'shell/rotate-logs',
		role: 'canary',
		baseline: { scores: [0.75, 1, 1, 1, 1, 1, 1, 1, 1, 1], cost: 0.17 },
		plugin: { scores: [0.75, 1, 1, 1, 1, 1, 1, 0.25, 1, 1], cost: 0.19 },
	},
	{
		id: 'http/retry-request',
		role: 'canary',
		baseline: { scores: [0.5, 1, 1, 1, 1, 0, 1, 1, 1, 1], cost: 0.21 },
		plugin: { scores: [1, 1, 1, 0.25, 0, 0, 1, 1, 1, 1], cost: 0.24 },
	},
] as const;

/** The verdict of each role, which the scoring of Ascendo computes from `CASES`. */
export type Verdict = (typeof VERDICTS)[number];
export const VERDICTS = [
	{
		role: 'target',
		cases: 8,
		from: 0.590625,
		to: 0.7875,
		floor: 0,
		estimate: 0.196875,
		interval: { lower: 0.034812, upper: 0.358938 },
		verdict: 'IMPROVED',
	},
	{
		role: 'canary',
		cases: 12,
		from: 0.958333,
		to: 0.952083,
		floor: -0.1,
		estimate: -0.00625,
		interval: { lower: -0.065394, upper: 0.052099 },
		verdict: 'SUSTAINED',
	},
] as const;

/** Pass@k and pass^k for k from 1 to 10 from the scores of the sample cases. */
export const RELIABILITY = {
	target: [
		{
			condition: 'baseline',
			label: 'Baseline',
			any: [0.35, 0.55, 0.67, 0.746, 0.798, 0.833, 0.856, 0.869, 0.875, 0.875],
			every: [0.35, 0.15, 0.07, 0.033, 0.014, 0.005, 0.001, 0, 0, 0],
		},
		{
			condition: 'plugin',
			label: 'Plugin',
			any: [0.6125, 0.828, 0.91, 0.948, 0.969, 0.983, 0.992, 0.997, 1, 1],
			every: [0.6125, 0.397, 0.265, 0.177, 0.117, 0.076, 0.048, 0.028, 0.013, 0],
		},
	],
	canary: [
		{
			condition: 'baseline',
			label: 'Baseline',
			any: [0.925, 0.994, 1, 1, 1, 1, 1, 1, 1, 1],
			every: [0.925, 0.856, 0.792, 0.733, 0.681, 0.633, 0.592, 0.556, 0.525, 0.5],
		},
		{
			condition: 'plugin',
			label: 'Plugin',
			any: [0.917, 0.987, 0.999, 1, 1, 1, 1, 1, 1, 1],
			every: [0.917, 0.846, 0.788, 0.739, 0.699, 0.667, 0.64, 0.619, 0.6, 0.583],
		},
	],
} as const;
