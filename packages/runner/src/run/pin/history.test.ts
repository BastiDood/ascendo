import { describe, expect, test } from 'vitest';

import { formatError } from '@ascendo/core';

import { InvalidPinError } from './file.ts';
import { resolveSnapshot, snapshot, parseTimestamp } from './history.ts';

const earlier = { startedAt: '2026-01-12T23:59:59Z', report: 'ab'.repeat(16) };
const later = { startedAt: '2026-01-13T00:00:00Z', report: 'aa'.repeat(16) };
const next = `2026-01-13T000000Z-${later.report}.json`;
const name = `2026-01-12T235959Z-${earlier.report}.json`;

test('exposes the Pin problem and renders the original cause once', () => {
	expect.assertions(4);

	const cause = new SyntaxError('Unexpected token');
	const error = new InvalidPinError(name, 'syntax', { cause });
	expect(error.file).toBe(name);
	expect(error.problem).toBe('syntax');
	expect(error.cause).toBe(cause);
	expect(formatError(error).split(cause.message)).toHaveLength(2);
});

describe(snapshot, () => {
	test('parses the same identity from report and Pin filenames', () => {
		expect.assertions(3);

		expect(parseTimestamp('2026-01-12T235959Z')).toBe(earlier.startedAt);
		expect(snapshot(name)).toStrictEqual({ ...earlier, name });
		expect(snapshot(next)).toStrictEqual({ ...later, name: next });
	});

	test.for([
		`../${name}`,
		`..\\${name}`,
		`/${name}`,
		`${name}\n${name}`,
		name.replace('01-12', '02-30'),
		name.replace('235959', '240000'),
		name.replace('235959', '235960'),
		name.replace('235959', '23:59:59'),
		name.replace('235959', '235959.000'),
		name.replace('Z-', '+0000-'),
		name.replace(earlier.report, 'abcd'),
	])('rejects invalid selection %s', value => {
		expect.assertions(1);

		expect(snapshot(value)).toBeUndefined();
	});
});

describe(resolveSnapshot, () => {
	test('selects an older Pin by unique prefix and refuses ambiguous or missing IDs', () => {
		expect.assertions(3);

		const entries = [name, next, name.replace('01-12', '02-30')];
		expect(resolveSnapshot('AB', entries)).toMatchObject(earlier);
		expect(() => resolveSnapshot('a', entries)).toThrow('Ambiguous Pin ID');
		expect(() => resolveSnapshot('b', entries)).toThrow('No retained Pin');
	});
});
