import type { RoleVerdict } from '@ascendo/core';
import { describe, expect, test } from 'vitest';

import { regressionOf } from './gate.ts';

describe(regressionOf, () => {
	test('names the roles of the plugin arm that regressed against the pin', () => {
		expect.assertions(1);

		expect(
			regressionOf({
				pin: pinWith([verdict('target', 'REGRESSED'), verdict('canary', 'SUSTAINED')]),
			}),
		).toBe(
			'The plugin regressed against the pin of 2026-11-20T00:00:00Z (report 3f2a9c1e) on the targets.',
		);
	});

	test('ignores a regression of the baseline arm and of a stopped invocation', () => {
		expect.assertions(2);

		const regressed = [verdict('target', 'REGRESSED')];

		expect(regressionOf({ pin: { ...pinWith([]), baseline: regressed } })).toBeUndefined();
		expect(
			regressionOf({
				stopped: { reason: 'interrupt' },
				pin: pinWith(regressed),
			}),
		).toBeUndefined();
	});
});

function pinWith(plugin: readonly RoleVerdict[]) {
	return {
		report: '3f2a9c1e0000000000000000000000aa',
		startedAt: '2026-11-20T00:00:00Z',
		changes: [],
		changed: [],
		plugin,
		baseline: [],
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
