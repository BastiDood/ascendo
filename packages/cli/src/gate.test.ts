import type { RoleVerdict } from '@ascendo/core';
import { describe, expect, test } from 'vitest';

import { runGate } from './gate.ts';

describe(runGate, () => {
	const issue = {
		grader: 'consent.ts',
		source: '+config.ts',
		runs: 2,
		misses: [2],
		incomplete: [],
		maxFailureRate: { failures: 0, per: 1 },
	};
	const evidence = {
		id: 'refund',
		plugin: { summary: { runs: 1 } },
		enforcement: { cleared: [], passed: [], failed: [], unresolved: [] },
	};

	const failed = {
		harness: 'a',
		report: {
			cases: [
				{
					...evidence,
					enforcement: { cleared: [], passed: [], failed: [issue], unresolved: [] },
				},
			],
		},
	};

	const unresolved = {
		harness: 'b',
		report: {
			cases: [
				{
					...evidence,
					enforcement: {
						cleared: [],
						passed: [],
						failed: [],
						unresolved: [{ ...issue, misses: [], incomplete: [2] }],
					},
				},
			],
		},
	};

	const clean = { harness: 'c', report: { cases: [evidence] } };
	const regression = {
		harness: 'd',
		report: { ...clean.report, pin: pinWith([verdict('target', 'REGRESSED')]) },
	};

	test('blocks without a Pin and keeps every reason across Harnesses', () => {
		expect.assertions(5);
		expect(runGate([failed], false)).toMatchObject({ code: 3 });
		expect(runGate([clean], false)).toMatchObject({ code: 0 });
		expect(runGate([unresolved], false)).toMatchObject({ code: 4 });
		expect(runGate([unresolved, regression], true)).toMatchObject({ code: 2 });
		const { code, messages } = runGate([failed, regression, unresolved], true);
		expect([code, messages.size]).toStrictEqual([3, 3]);
	});

	test('gives a stop precedence over a failed requirement on another Harness', () => {
		expect.assertions(2);
		const limited = {
			harness: 'b',
			report: { ...clean.report, stopped: { reason: 'rate_limit' } },
		} as const;
		const interrupted = {
			harness: 'c',
			report: { ...clean.report, stopped: { reason: 'interrupt' } },
		} as const;
		expect(runGate([failed, limited], false)).toMatchObject({ code: 1 });
		expect(runGate([limited, interrupted, failed], false)).toMatchObject({ code: 130 });
	});

	test('blocks a failed comparison and keeps unresolved Pin evidence visible', () => {
		expect.assertions(3);
		const requirement = {
			grader: 'amount.ts',
			source: '+config.ts',
			limit: { passes: 0, per: 1 },
		};
		const gap = {
			...requirement,
			policy: 'maxPassRateDrop',
			decision: 'unresolved',
			reason: 'missing-pin',
		} as const;
		const breach = {
			...requirement,
			policy: 'minPassRateChange',
			decision: 'failed',
			change: -1,
		} as const;
		const missing = {
			...evidence,
			enforcement: { ...evidence.enforcement, comparisons: [gap] },
		};
		const both = {
			...evidence,
			enforcement: { ...evidence.enforcement, comparisons: [gap, breach] },
		};

		expect(runGate([{ harness: 'a', report: { cases: [missing] } }], false)).toMatchObject({
			code: 4,
		});
		const { code, messages } = runGate([{ harness: 'a', report: { cases: [both] } }], false);
		expect(code).toBe(3);
		expect(messages.size).toBe(2);
	});
});

test('distinguishes missing Plugin Runs from a Pin conflict', () => {
	expect.assertions(3);
	const report = {
		cases: [
			{
				id: 'missing',
				plugin: { summary: { runs: 0 } },
				enforcement: { cleared: [], passed: [], failed: [], unresolved: [] },
			},
		],
	};
	expect(runGate([{ harness: 'a', report }], false)).toMatchObject({ code: 4 });
	expect(runGate([{ harness: 'a', report }], true)).toMatchObject({ code: 4 });
	expect(runGate([], true)).toMatchObject({ code: 5 });
});

test('reports only Plugin regressions against the Pin on a complete report', () => {
	expect.assertions(3);
	const pin = {
		...pinWith([verdict('target', 'REGRESSED'), verdict('canary', 'SUSTAINED')]),
		baseline: [verdict('canary', 'REGRESSED')],
	};
	const report = { cases: [], pin };
	const { messages } = runGate([{ harness: 'a', report }], false);
	expect([...messages]).toStrictEqual([
		'The plugin REGRESSED against pin `3f2a9c1e` (Nov 20, 2026) on the targets for `a`.',
	]);
	expect(
		runGate([{ harness: 'a', report: { cases: [], pin: { ...pin, plugin: [] } } }], false),
	).toMatchObject({ code: 0 });
	const { messages: stops } = runGate(
		[{ harness: 'a', report: { ...report, stopped: { reason: 'interrupt' } } }],
		false,
	);
	expect([...stops]).toStrictEqual(['Aborted.']);
});

function pinWith(plugin: readonly RoleVerdict[]) {
	return {
		report: '3f2a9c1e0000000000000000000000aa',
		startedAt: '2026-11-20T00:00:00Z',
		changes: [],
		changed: [],
		cases: {},
		baseline: [],
		plugin,
	};
}

function verdict(role: RoleVerdict['role'], value: RoleVerdict['verdict']) {
	return {
		role,
		test: 'non-regression',
		margin: 0.1,
		cases: 3,
		excluded: [],
		verdict: value,
	} satisfies RoleVerdict;
}
