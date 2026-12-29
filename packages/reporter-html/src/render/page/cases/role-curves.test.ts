import type { ComparedRoleSummary, SuiteSummary } from '@ascendo/reporter';
import { describe, expect, test } from 'vitest';

import { reliabilityOf } from './role-curves.ts';

const TWO = {
	cases: 2,
	excluded: [],
	passAtK: [0.5, 0.75],
	passHatK: [0.5, 0.25],
} satisfies SuiteSummary;

describe('coverage for Role Reliability', () => {
	test('omits a Baseline measured for only some Canaries', () => {
		expect.assertions(1);
		const baseline = { ...TWO, cases: 1, excluded: ['checkout'] };
		const role = { role: 'canary', baseline, plugin: TWO } satisfies ComparedRoleSummary;
		const result = reliabilityOf({ roles: [role] }, 'canary');
		expect(result?.curves.map(({ condition }) => condition)).toStrictEqual(['plugin']);
	});

	test('requires two Counted Runs per Case in at least one Condition', () => {
		expect.assertions(1);
		const baseline = { cases: 0, excluded: ['checkout', 'refund'], passAtK: [], passHatK: [] };
		const plugin = { ...TWO, passAtK: [0.5], passHatK: [0.5] };
		const role = { role: 'target', baseline, plugin } satisfies ComparedRoleSummary;
		expect(reliabilityOf({ roles: [role] }, 'target')).toBeUndefined();
	});

	test('retains deeper observations and uses the greatest common k in the summary', () => {
		expect.assertions(2);
		const plugin = { ...TWO, passAtK: [0.5, 0.75, 0.9], passHatK: [0.5, 0.25, 0.1] };
		const role = { role: 'target', baseline: TWO, plugin } satisfies ComparedRoleSummary;
		const result = reliabilityOf({ roles: [role] }, 'target');
		expect(result?.curves.map(({ any }) => any.length)).toStrictEqual([2, 3]);
		expect(result).toMatchObject({ depth: 2, k: { ticks: [1, 2, 3] } });
	});
});
