import { describe, expect, test } from 'vitest';

import { boundsOf, describeBounds, match, withinBounds } from './match.ts';

describe('plain values', () => {
	test('names the nested path of each mismatch', async () => {
		expect.assertions(1);

		const value = { issue: { id: 17, labels: ['bug'] } };

		await expect(
			match(value, { issue: { id: 4820, labels: ['crash'] } }, ['input']),
		).resolves.toStrictEqual([
			'input.issue.id: expected 4820, got 17',
			"input.issue.labels[0]: expected 'crash', got 'bug'",
		]);
	});

	test('requires equal array lengths but accepts subsets of each object', async () => {
		expect.assertions(2);

		await expect(match([1, 2], [1], ['ids'])).resolves.toStrictEqual([
			'ids: expected 1 items, got 2',
		]);
		await expect(match([{ id: 1, name: 'a' }], [{ id: 1 }], [])).resolves.toStrictEqual([]);
	});

	test('shortens a long value in the issue', async () => {
		expect.assertions(1);

		const [issue = ''] = await match('a'.repeat(5000), 'b', ['content']);
		expect(issue).toContain('4000 more characters');
	});

	test('compares scalars with Object.is', async () => {
		expect.assertions(3);

		await expect(match(Number.NaN, Number.NaN, [])).resolves.toStrictEqual([]);
		await expect(match(0, -0, [])).resolves.toStrictEqual(['expected -0, got 0']);
		await expect(match('4820', 4820, [])).resolves.toStrictEqual(["expected 4820, got '4820'"]);
	});

	test('reports a missing object or key', async () => {
		expect.assertions(2);

		await expect(match(null, { id: 1 }, ['input'])).resolves.toStrictEqual([
			'input: expected an object, got null',
		]);
		await expect(match({}, { id: 1 }, [])).resolves.toStrictEqual([
			'id: expected 1, got undefined',
		]);
	});
});

describe('schemas', () => {
	test('treats an object without a validating `~standard` as a plain subset', async () => {
		expect.assertions(1);
		await expect(match({ '~standard': 1 }, { '~standard': 2 }, [])).resolves.toStrictEqual([
			'~standard: expected 2, got 1',
		]);
	});

	test('keeps nested issues in field order across asynchronous validation', async () => {
		expect.assertions(1);
		const schema = {
			'~standard': {
				version: 1,
				vendor: 'test',
				validate: async () =>
					await Promise.resolve({
						issues: [{ message: 'invalid', path: ['items', { key: 0 }, 'id'] }],
					}),
			},
		} as const;
		const actual = { before: 1, data: {}, after: 2, extra: {} };
		const expected = { before: 3, data: schema, after: 4, extra: schema };
		await expect(match(actual, expected, ['input'])).resolves.toStrictEqual([
			'input.before: expected 3, got 1',
			'input.data.items[0].id: invalid',
			'input.after: expected 4, got 2',
			'input.extra.items[0].id: invalid',
		]);
	});
});

describe('predicates', () => {
	test('surfaces a sibling failure before a more deeply nested failure', async () => {
		expect.assertions(1);

		const sibling = new Error('sibling');
		const expected = {
			nested: {
				id() {
					throw new Error('nested');
				},
			},
			name() {
				throw sibling;
			},
		};

		await expect(match({ nested: {} }, expected, [])).rejects.toBe(sibling);
	});

	test('checks nested predicates and names rejected inputs', async () => {
		expect.assertions(2);

		await expect(match({ id: 3 }, { id: positive }, ['input'])).resolves.toStrictEqual([]);
		await expect(match(-3, positive, ['input'])).resolves.toStrictEqual([
			'input: -3 fails the predicate',
		]);
	});
});

function positive(value: number) {
	return value > 0;
}

describe('times', () => {
	test('checks an exact count or an inclusive range', () => {
		expect.assertions(5);

		const twice = boundsOf(2);
		expect(withinBounds(2, twice)).toBe(true);
		expect(withinBounds(3, twice)).toBe(false);
		expect(withinBounds(0, boundsOf())).toBe(false);
		expect(withinBounds(5, boundsOf({ max: 4 }))).toBe(false);
		expect(withinBounds(3, boundsOf({ min: 1, max: 3 }))).toBe(true);
	});

	test('describes the expected count', () => {
		expect.assertions(4);

		expect(describeBounds(boundsOf(2))).toBe('exactly 2');
		expect(describeBounds(boundsOf({ min: 1 }))).toBe('at least 1');
		expect(describeBounds(boundsOf({ max: 3 }))).toBe('at most 3');
		expect(describeBounds(boundsOf({ min: 1, max: 3 }))).toBe('1 to 3');
	});
});

describe('callable schemas', () => {
	test('validates a callable Standard Schema instead of calling it as a predicate', async () => {
		expect.assertions(1);

		const standard = {
			version: 1,
			vendor: 'test',
			validate: () => ({ issues: [{ message: 'not a number' }] }),
		} as const;
		const callable = Object.assign(() => true, { '~standard': standard });
		await expect(match('x', callable, ['input'])).resolves.toStrictEqual([
			'input: not a number',
		]);
	});
});
