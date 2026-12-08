import { describe, expect, test } from 'vitest';

import { selectServers, UnknownServerError } from './servers.ts';

const docs = { id: 'docs' };
const mail = { id: 'mail' };
const tracker = { id: 'tracker' };
const SUITE = [docs, mail, tracker];

describe(selectServers, () => {
	test('gives every server of the suite to a session that declares none', () => {
		expect.assertions(1);

		const { set } = selectServers('Case a', void 0, SUITE);

		expect(set).toStrictEqual(SUITE);
	});

	test('gives the declared servers in suite order and none for an empty set', () => {
		expect.assertions(2);

		const { set: declared } = selectServers('Case a', ['tracker', 'docs', 'tracker'], SUITE);
		const { set: empty } = selectServers('Case a', [], SUITE);

		expect(declared).toStrictEqual([docs, tracker]);
		expect(empty).toStrictEqual([]);
	});

	test('rejects a server that the suite does not have', () => {
		expect.assertions(1);

		expect(() => selectServers('Case a', ['calendar'], SUITE)).toThrow(
			new UnknownServerError('Case a', 'calendar'),
		);
	});
});
