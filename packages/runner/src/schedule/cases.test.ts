import { expect, test } from 'vitest';

import { caseOf, checkOf } from '#suite/discover/cases/case.fixture.ts';

import { comparesBaseline } from './cases.ts';

const SOURCE = '+config.ts';
const NONE = { minPassRateChange: null, maxPassRateDrop: null, maxEffectDrop: null };
const ACTIVE = { source: SOURCE, limit: { passes: 0, per: 1 } };
const CLEARED = { source: SOURCE, limit: null };

test.for([
	['minPassRateChange', ACTIVE, true],
	['maxEffectDrop', ACTIVE, true],
	['maxPassRateDrop', ACTIVE, false],
	['maxEffectDrop', CLEARED, false],
] as const)('`%s` with %o reads the Baseline: %s', ([policy, requirement, reads]) => {
	expect.assertions(1);
	const comparisons = { ...NONE, [policy]: requirement };
	const graders = [checkOf('answer.ts'), checkOf('amount.ts', { comparisons })];
	expect(comparesBaseline(caseOf({ graders }))).toBe(reads);
});
