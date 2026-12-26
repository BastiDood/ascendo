import { join, relative } from 'node:path';

import { describe, expect, test } from 'vitest';

import { sessionPathsOf } from './homes.ts';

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
