import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { Workspaces } from './workspaces.ts';

describe(Workspaces, () => {
	test('runs the tasks of one key in turn in one directory, also after a failure', async () => {
		expect.assertions(3);

		const workspaces = new Workspaces('root');
		const events: string[] = [];
		const gate = Promise.withResolvers<undefined>();
		const key = 'a'.repeat(64);

		const first = workspaces.run(key, async cwd => {
			events.push(`start 1 ${cwd}`);
			await gate.promise;
			throw new Error('failed');
		});
		const second = workspaces.run(key, async cwd => {
			events.push(`start 2 ${cwd}`);
			return await Promise.resolve(2);
		});
		const other = workspaces.run('b'.repeat(64), async () => {
			events.push('start other');
			return await Promise.resolve(3);
		});

		await other;
		gate.resolve(void 0);

		await expect(first).rejects.toThrow('failed');
		await expect(second).resolves.toBe(2);

		const directory = join('root', 'a'.repeat(16));
		expect(events).toStrictEqual([
			`start 1 ${directory}`,
			'start other',
			`start 2 ${directory}`,
		]);
	});
});
