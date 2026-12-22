import { describe, expect, test } from 'vitest';

import { ancestorsOf, isAtOrBelow, normalizePath } from './paths.ts';

describe(ancestorsOf, () => {
	test('walks up to the directory below the root', () => {
		expect.assertions(2);

		expect(ancestorsOf('skills/triage/scripts/run.sh').toArray()).toStrictEqual([
			'skills/triage/scripts',
			'skills/triage',
			'skills',
		]);
		expect(ancestorsOf('SKILL.md').toArray()).toStrictEqual([]);
	});
});

describe(isAtOrBelow, () => {
	test('matches whole segments only', () => {
		expect.assertions(4);

		expect(isAtOrBelow('skills/a', 'skills/a')).toBe(true);
		expect(isAtOrBelow('skills/a', 'skills/a/SKILL.md')).toBe(true);
		expect(isAtOrBelow('skills/a', 'skills/ab/SKILL.md')).toBe(false);
		expect(isAtOrBelow('', 'skills/a/SKILL.md')).toBe(true);
	});
});

describe(normalizePath, () => {
	test('drops dot segments and the trailing slash', () => {
		expect.assertions(4);

		expect(normalizePath('./skills//a/../b/')).toBe('skills/b');
		expect(normalizePath('./')).toBe('');
		expect(normalizePath('./a/..')).toBe('');
		expect(normalizePath('./../a')).toBe('../a');
	});
});
