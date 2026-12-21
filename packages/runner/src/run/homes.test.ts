import { join, relative } from 'node:path';

import { describe, expect, test } from 'vitest';

import { attemptPaths, sessionPathsOf } from './homes.ts';

describe(attemptPaths, () => {
	test('reuses the same paths for sequential Runs', () => {
		expect.assertions(1);
		const key = 'a'.repeat(64);
		expect(attemptPaths('root', key, { attempt: 1, runs: 'sequential' })).toStrictEqual(
			attemptPaths('root', key, { attempt: 2, runs: 'sequential' }),
		);
	});

	test('separates all directories of parallel Attempts', () => {
		expect.assertions(4);
		const key = 'a'.repeat(64);
		const first = attemptPaths('root', key, { attempt: 1, runs: 'parallel' });
		const second = attemptPaths('root', key, { attempt: 2, runs: 'parallel' });
		for (const field of ['home', 'cwd', 'state', 'temp'] as const) {
			expect(first[field]).not.toBe(second[field]);
		}
	});
});

describe(sessionPathsOf, () => {
	test('gives each home a state directory of its own, outside that home', () => {
		expect.assertions(4);

		const agents = join('ascendo-a', 'codex', '+agents');
		const { home, state, temp, cwd } = sessionPathsOf(join(agents, '0fb5'), '+workspace');
		const { state: other } = sessionPathsOf(join(agents, '9a1e'), '+workspace');

		expect(relative(home, state).startsWith('..')).toBe(true);
		expect(state).not.toBe(other);
		expect(temp).toBe(join(home, '+tmp'));
		expect(relative(cwd, temp)).toBe(join('..', '+tmp'));
	});
});
