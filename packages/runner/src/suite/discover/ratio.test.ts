import { expect, test } from 'vitest';

import { reduceRatio, UNIT_INTERVAL, PASS_RATE_CHANGE, EFFECT_DROP } from './parse/ratio.ts';

test('rate limits exclude values outside each interval before reduction', () => {
	expect.assertions(4);
	expect(reduceRatio(-1, 3, UNIT_INTERVAL)).toBeUndefined();
	expect(reduceRatio(4, 3, UNIT_INTERVAL)).toBeUndefined();
	expect(reduceRatio(-4, 3, PASS_RATE_CHANGE)).toBeUndefined();
	expect(reduceRatio(7, 3, EFFECT_DROP)).toBeUndefined();
});

test('equivalent limits reduce to a signed numerator and a positive denominator', () => {
	expect.assertions(2);
	expect(reduceRatio(-6, 9, PASS_RATE_CHANGE)).toStrictEqual({ numerator: -2, per: 3 });
	expect(reduceRatio(0, 7, UNIT_INTERVAL)).toStrictEqual({ numerator: 0, per: 1 });
});
