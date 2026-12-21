import { join, relative } from 'node:path';

import { describe, expect, test } from 'vitest';

import { Homes, sessionPathsOf } from './homes.ts';

describe(Homes, () => {
	test('runs the tasks of one key in turn in one home, also after a failure', async () => {
		expect.assertions(3);

		const homes = new Homes('root');
		const events: string[] = [];
		const gate = Promise.withResolvers<undefined>();
		const key = 'a'.repeat(64);

		const first = homes.run(key, async ({ cwd }) => {
			events.push(`start 1 ${cwd}`);
			await gate.promise;
			throw new Error('failed');
		});
		const second = homes.run(key, async ({ cwd }) => {
			events.push(`start 2 ${cwd}`);
			return await Promise.resolve(2);
		});
		const other = homes.run('b'.repeat(64), async () => {
			events.push('start other');
			return await Promise.resolve(3);
		});

		await other;
		gate.resolve(void 0);

		await expect(first).rejects.toThrow('failed');
		await expect(second).resolves.toBe(2);

		const cwd = join('root', 'a'.repeat(16), '+workspace');
		expect(events).toStrictEqual([`start 1 ${cwd}`, 'start other', `start 2 ${cwd}`]);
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
