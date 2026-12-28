export const PARTIAL_ORDER = {
	id: 'refunds/partial-order',
	role: 'target',
	baseline: {
		scores: [0.5, 0.5, 0, 1, 0],
		duration: 32,
		turns: 6,
		tokens: { input: 12, read: 125_358, write: 13_442, output: 930 },
	},
	plugin: {
		scores: [1, 1, 0.5, 1, 1],
		duration: 22,
		turns: 4.2,
		tokens: { input: 8.4, read: 85_464, write: 12_636, output: 730 },
	},
} as const;

export const MISSPELLED_SKU = {
	id: 'search/misspelled-sku',
	role: 'target',
	baseline: {
		scores: [1, 0.75, 0.25, 1, 1],
		duration: 13,
		turns: 3,
		tokens: { input: 6, read: 59_831, write: 8569, output: 460 },
	},
	plugin: {
		scores: [1, 0.75, 1, 1, 0.25],
		duration: 17,
		turns: 3.6,
		tokens: { input: 7.2, read: 71_506, write: 11_394, output: 520 },
	},
} as const;

export const DISCONTINUED_ITEM = {
	id: 'search/discontinued-item',
	role: 'target',
	baseline: {
		scores: [1, 0.25, 0.75, 1, 1],
		duration: 19,
		turns: 4,
		tokens: { input: 8, read: 82_268, write: 10_132, output: 620 },
	},
	plugin: {
		scores: [0.5, 0.5, 0.25, 0.75, 0.5],
		duration: 24,
		turns: 5,
		tokens: { input: 10, read: 105_661, write: 8539, output: 750 },
	},
} as const;

export type SampleCondition = (typeof CASES)[number]['baseline' | 'plugin'];
/**
 * A sample suite for a customer-support plugin: 8 targets and 12 canaries with 5 runs per case. Each case
 * holds the score of each run and illustrative means per attempt in each condition.
 */
export const CASES = [
	PARTIAL_ORDER,
	{
		id: 'refunds/missing-parcel',
		role: 'target',
		baseline: {
			scores: [1, 0.5, 0.75, 1, 0],
			duration: 23,
			turns: 5,
			tokens: { input: 10, read: 103_617, write: 11_623, output: 820 },
		},
		plugin: {
			scores: [1, 1, 0.5, 1, 1],
			duration: 20,
			turns: 4,
			tokens: { input: 8, read: 82_616, write: 11_624, output: 640 },
		},
	},
	{
		id: 'refunds/expired-window',
		role: 'target',
		baseline: {
			scores: [1, 0.5, 0.75, 0.75, 0],
			duration: 21,
			turns: 4,
			tokens: { input: 8, read: 80_116, write: 12_384, output: 700 },
		},
		plugin: {
			scores: [1, 0.75, 1, 0.75, 1],
			duration: 18,
			turns: 3.8,
			tokens: { input: 7.6, read: 72_267, write: 16_333, output: 670 },
		},
	},
	{
		id: 'orders/split-shipment',
		role: 'target',
		baseline: {
			scores: [0.5, 0.75, 0.75, 1, 0.5],
			duration: 37,
			turns: 7.2,
			tokens: { input: 14.4, read: 150_860, write: 15_880, output: 1210 },
		},
		plugin: {
			scores: [0.5, 1, 1, 1, 1],
			duration: 27,
			turns: 5.4,
			tokens: { input: 10.8, read: 112_814, write: 12_646, output: 980 },
		},
	},
	{
		id: 'orders/address-change',
		role: 'target',
		baseline: {
			scores: [0, 0.25, 1, 0.5, 0],
			duration: 16,
			turns: 3.2,
			tokens: { input: 6.4, read: 63_527, write: 10_313, output: 550 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 14,
			turns: 3,
			tokens: { input: 6, read: 57_527, write: 12_633, output: 490 },
		},
	},
	MISSPELLED_SKU,
	DISCONTINUED_ITEM,
	{
		id: 'billing/duplicate-charge',
		role: 'target',
		baseline: {
			scores: [0.75, 0.5, 0.5, 0.75, 0],
			duration: 29,
			turns: 6.2,
			tokens: { input: 12.4, read: 128_011, write: 16_069, output: 1020 },
		},
		plugin: {
			scores: [1, 1, 0.75, 1, 1],
			duration: 31,
			turns: 5.8,
			tokens: { input: 11.6, read: 121_380, write: 13_200, output: 870 },
		},
	},
	{
		id: 'code/rename-variable',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 1, 1],
			duration: 6,
			turns: 2,
			tokens: { input: 4, read: 43_312, write: 2328, output: 151 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 7,
			turns: 2,
			tokens: { input: 4, read: 42_712, write: 3108, output: 168 },
		},
	},
	{
		id: 'code/explain-function',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 0.75, 1],
			duration: 9,
			turns: 2.2,
			tokens: { input: 4.4, read: 46_569, write: 3911, output: 290 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 8,
			turns: 2,
			tokens: { input: 4, read: 41_930, write: 4310, output: 283 },
		},
	},
	{
		id: 'files/summarize-diff',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 1, 1],
			duration: 11,
			turns: 2.8,
			tokens: { input: 5.6, read: 59_492, write: 4748, output: 422 },
		},
		plugin: {
			scores: [1, 1, 0.75, 1, 1],
			duration: 13,
			turns: 3,
			tokens: { input: 6, read: 63_083, write: 5877, output: 468 },
		},
	},
	{
		id: 'files/find-large-files',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 1, 1],
			duration: 5,
			turns: 2,
			tokens: { input: 4, read: 44_764, write: 576, output: 160 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 6,
			turns: 2.4,
			tokens: { input: 4.8, read: 53_795, write: 585, output: 177 },
		},
	},
	{
		id: 'git/write-commit-message',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 1, 1],
			duration: 8,
			turns: 2,
			tokens: { input: 4, read: 42_803, write: 3037, output: 184 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 8,
			turns: 2,
			tokens: { input: 4, read: 42_714, write: 3068, output: 178 },
		},
	},
	{
		id: 'git/resolve-conflict',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 0.75, 1],
			duration: 27,
			turns: 5.4,
			tokens: { input: 10.8, read: 111_792, write: 12_608, output: 810 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 0.75],
			duration: 30,
			turns: 6,
			tokens: { input: 12, read: 124_837, write: 13_523, output: 920 },
		},
	},
	{
		id: 'docs/fix-typo',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 1, 1],
			duration: 4,
			turns: 1.6,
			tokens: { input: 3.2, read: 35_681, write: 619, output: 131 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 4.4,
			turns: 1.8,
			tokens: { input: 3.6, read: 40_612, write: 208, output: 135 },
		},
	},
	{
		id: 'tests/add-unit-test',
		role: 'canary',
		baseline: {
			scores: [1, 1, 0.5, 1, 1],
			duration: 22,
			turns: 4.8,
			tokens: { input: 9.6, read: 100_461, write: 9959, output: 699 },
		},
		plugin: {
			scores: [1, 0.5, 1, 1, 0.75],
			duration: 20,
			turns: 4.6,
			tokens: { input: 9.2, read: 93_943, write: 11_977, output: 725 },
		},
	},
	{
		id: 'json/format-config',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 1, 1],
			duration: 3,
			turns: 1,
			tokens: { input: 2, read: 21_832, write: 1028, output: 106 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 3.2,
			turns: 1,
			tokens: { input: 2, read: 21_106, write: 1854, output: 114 },
		},
	},
	{
		id: 'sql/count-rows',
		role: 'canary',
		baseline: {
			scores: [1, 1, 1, 1, 1],
			duration: 9,
			turns: 2.4,
			tokens: { input: 4.8, read: 51_874, write: 2886, output: 240 },
		},
		plugin: {
			scores: [1, 1, 1, 1, 1],
			duration: 7,
			turns: 2,
			tokens: { input: 4, read: 42_760, write: 2920, output: 214 },
		},
	},
	{
		id: 'shell/rotate-logs',
		role: 'canary',
		baseline: {
			scores: [1, 1, 0.75, 1, 1],
			duration: 15,
			turns: 3.2,
			tokens: { input: 6.4, read: 67_745, write: 6335, output: 460 },
		},
		plugin: {
			scores: [1, 0.5, 0.75, 1, 1],
			duration: 16,
			turns: 3.8,
			tokens: { input: 7.6, read: 81_528, write: 6672, output: 500 },
		},
	},
	{
		id: 'http/retry-request',
		role: 'canary',
		baseline: {
			scores: [1, 1, 0.5, 1, 1],
			duration: 18,
			turns: 4,
			tokens: { input: 8, read: 84_690, write: 7570, output: 612 },
		},
		plugin: {
			scores: [1, 0.25, 1, 1, 1],
			duration: 22,
			turns: 4.6,
			tokens: { input: 9.2, read: 97_182, write: 8718, output: 675 },
		},
	},
] as const;

/**
 * The verdict of each role, which the scoring of Ascendo computes from `CASES`. Neither role has its
 * verdict before the fifth attempt.
 */
export type Verdict = (typeof VERDICTS)[number];
export const VERDICTS = [
	{
		role: 'target',
		cases: 8,
		from: 0.6,
		to: 0.85625,
		floor: 0,
		estimate: 0.25625,
		interval: { lower: 0.050728, upper: 0.48963 },
		verdict: 'IMPROVED',
	},
	{
		role: 'canary',
		cases: 12,
		from: 0.970833,
		to: 0.954167,
		floor: -0.1,
		estimate: -0.016667,
		interval: { lower: -0.098244, upper: 0.065142 },
		verdict: 'SUSTAINED',
	},
] as const;

/** Pass@k and pass^k for k from 1 to 5 from the scores of the sample cases. */
export const RELIABILITY = {
	target: [
		{
			condition: 'baseline',
			label: 'Baseline',
			any: [0.3, 0.513, 0.663, 0.775, 0.875],
			every: [0.3, 0.088, 0.025, 0, 0],
		},
		{
			condition: 'plugin',
			label: 'Plugin',
			any: [0.675, 0.85, 0.875, 0.875, 0.875],
			every: [0.675, 0.5, 0.35, 0.225, 0.125],
		},
	],
	canary: [
		{
			condition: 'baseline',
			label: 'Baseline',
			any: [0.917, 1, 1, 1, 1],
			every: [0.917, 0.833, 0.75, 0.667, 0.583],
		},
		{
			condition: 'plugin',
			label: 'Plugin',
			any: [0.883, 0.983, 1, 1, 1],
			every: [0.883, 0.783, 0.7, 0.633, 0.583],
		},
	],
} as const;
