import { commandOutcome, type GateInput, type PinVerdict } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import { runGate } from './gate.ts';

const CONFLICT = {
	harness: 'a',
	report: 'reference',
	file: 'pin',
	cases: ['missing'],
	plugins: ['plugin'],
	shared: [],
};
const ENFORCEMENT = {
	cleared: [],
	blocked: [],
	passed: [],
	failed: [],
	unresolved: [],
	comparisons: [],
};

describe(runGate, () => {
	const issue = {
		grader: 'consent.ts',
		source: '+config.ts',
		runs: 2,
		interrupted: 0,
		misses: [2],
		incomplete: [],
		unavailable: [],
		policy: 'maxFailureRate' as const,
		limit: { failures: 0, per: 1 },
	};
	const evidence = { id: 'refund', plugin: { summary: { runs: 1 } }, enforcement: ENFORCEMENT };

	const failed = {
		harness: 'a',
		report: {
			runs: [],
			cases: [{ ...evidence, enforcement: { ...ENFORCEMENT, failed: [issue] } }],
		},
	};

	const unresolved = {
		harness: 'b',
		report: {
			runs: [],
			cases: [
				{
					...evidence,
					enforcement: {
						...ENFORCEMENT,
						unresolved: [{ ...issue, misses: [], incomplete: [2] }],
					},
				},
			],
		},
	};

	const clean = { harness: 'c', report: { runs: [], cases: [evidence] } };
	const regression = {
		harness: 'd',
		report: { ...clean.report, pin: pinWith(verdict('target', 'REGRESSED')) },
	};

	test('blocks without a Pin and keeps every reason across Harnesses', () => {
		expect.assertions(5);
		expect(gate([failed])).toMatchObject({ code: 3 });
		expect(gate([clean])).toMatchObject({ code: 0 });
		expect(gate([unresolved])).toMatchObject({ code: 4 });
		expect(gate([unresolved, regression])).toMatchObject({ code: 2 });
		const { code, messages } = gate([failed, regression, unresolved]);
		expect([code, messages.size]).toStrictEqual([3, 3]);
	});

	test('a Blocked Plugin Run fails the command', () => {
		expect.assertions(2);
		const blocked = { ...evidence, enforcement: { ...evidence.enforcement, blocked: [2] } };
		const { code, messages } = gate([{ harness: 'a', report: { runs: [], cases: [blocked] } }]);
		expect(code).toBe(3);
		expect(messages.size).toBe(1);
	});

	test('an errored Run fails the command before any requirement', () => {
		expect.assertions(2);
		const runs = [{ status: 'errored' }, { status: 'completed' }] as const;
		const errored = { harness: 'b', report: { ...clean.report, runs } };
		const { code, messages } = gate([failed, errored]);
		expect(code).toBe(1);
		expect(messages.size).toBe(2);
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
		expect(gate([failed, limited])).toMatchObject({ code: 1 });
		expect(gate([limited, interrupted, failed])).toMatchObject({ code: 130 });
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
			change: { lower: -1, upper: -1 },
		} as const;
		const missing = {
			...evidence,
			enforcement: { ...evidence.enforcement, comparisons: [gap] },
		};
		const both = {
			...evidence,
			enforcement: { ...evidence.enforcement, comparisons: [gap, breach] },
		};

		expect(gate([{ harness: 'a', report: { runs: [], cases: [missing] } }])).toMatchObject({
			code: 4,
		});
		const { code, messages } = gate([{ harness: 'a', report: { runs: [], cases: [both] } }]);
		expect(code).toBe(3);
		expect(messages.size).toBe(2);
	});
});

test('distinguishes missing Plugin Runs from a Pin conflict', () => {
	expect.assertions(3);
	const report = {
		runs: [],
		cases: [{ id: 'missing', plugin: { summary: { runs: 0 } }, enforcement: ENFORCEMENT }],
	};
	expect(gate([{ harness: 'a', report }])).toMatchObject({ code: 4 });
	expect(gate([{ harness: 'a', report: { ...report, pinConflict: CONFLICT } }])).toMatchObject({
		code: 4,
	});
	expect(
		gate([{ harness: 'a', report: { runs: [], cases: [], pinConflict: CONFLICT } }]),
	).toMatchObject({
		code: 5,
	});
});

test('reports only Plugin regressions against the Pin on a complete report', () => {
	expect.assertions(3);
	const pin = {
		...pinWith(verdict('target', 'REGRESSED'), verdict('canary', 'SUSTAINED')),
		baseline: [verdict('canary', 'REGRESSED')],
	};
	const report = { runs: [], cases: [], pin };
	const { messages } = gate([{ harness: 'a', report }]);
	expect(messages.values().toArray()).toStrictEqual([
		'The plugin REGRESSED against pin `3f2a9c1e` (Nov 20, 2026) on the targets for `a`.',
	]);
	expect(
		gate([{ harness: 'a', report: { runs: [], cases: [], pin: { ...pin, plugin: [] } } }]),
	).toMatchObject({ code: 0 });
	const { messages: stops } = gate([
		{ harness: 'a', report: { ...report, stopped: { reason: 'interrupt' } } },
	]);
	expect(stops.values().toArray()).toStrictEqual(['Aborted.']);
});

function pinWith(...plugin: readonly PinVerdict[]) {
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

function verdict(role: PinVerdict['role'], value: PinVerdict['verdict']) {
	return {
		role,
		test: 'non-regression',
		margin: 0.1,
		cases: 3,
		attempts: 1,
		excluded: [],
		verdict: value,
	} satisfies PinVerdict;
}

function gate(reports: Iterable<GateInput>) {
	return runGate(commandOutcome(reports));
}
