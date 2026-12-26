import { expect, test } from 'vitest';

import { isUsable } from './resume.ts';

const WRITTEN = { invocation: 'temporary/one', version: '1.2.0' };

test.for([
	{ known: WRITTEN, usable: true },
	{ known: { ...WRITTEN, version: '1.3.0' }, usable: false },
	// The history names files that are gone.
	{ known: { ...WRITTEN, invocation: 'temporary/two' }, usable: false },
	// The listing assumes the usual directory.
	{ known: { version: '1.2.0' }, usable: true },
	{ known: { version: '1.3.0' }, usable: false },
])('a history written in another context of $known is usable: $usable', ({ known, usable }) => {
	expect.assertions(1);
	expect(isUsable(WRITTEN, known)).toBe(usable);
});
