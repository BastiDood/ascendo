import { describe, expect, test } from 'vitest';

import { SessionHomes } from './homes.ts';

const KEY = 'a'.repeat(64);

describe(SessionHomes, () => {
	test('separates all directories of two Sessions', () => {
		expect.assertions(4);
		const homes = new SessionHomes('root');
		const first = homes.next(KEY);
		const second = homes.next(KEY);
		for (const field of ['home', 'cwd', 'state', 'temp'] as const) {
			expect(first[field]).not.toBe(second[field]);
		}
	});

	test('a new Session never takes the directory that a resumed one installs into', () => {
		expect.assertions(1);
		const { state: earlier } = new SessionHomes('root').next(KEY);
		const homes = new SessionHomes('root');
		homes.reserve(earlier);
		const { state } = homes.next(KEY);
		expect(state).not.toBe(earlier);
	});
});
