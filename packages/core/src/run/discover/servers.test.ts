import { describe, expect, test } from 'vitest';

import { selectServers, UnknownServerError } from './servers.ts';

const docs = { id: 'docs' };
const mail = { id: 'mail' };
const tracker = { id: 'tracker' };
const SUITE = [docs, mail, tracker];
const ALL = { suite: SUITE, set: SUITE };

describe(selectServers, () => {
	test('gives every server of the suite to a session that declares none', () => {
		expect.assertions(1);

		const { set } = selectServers('Case a', ALL);

		expect(set).toStrictEqual(SUITE);
	});

	test('inherits a restricted Server Set and lets a root replace or clear it', () => {
		expect.assertions(3);
		const defaults = selectServers('+config.ts', ALL, ['mail']);
		const { set: inherited } = selectServers('Case a', defaults);
		const { set: replaced } = selectServers('Turn b', defaults, ['docs']);
		const { set: cleared } = selectServers('Case c', defaults, []);

		expect(inherited).toStrictEqual([mail]);
		expect(replaced).toStrictEqual([docs]);
		expect(cleared).toStrictEqual([]);
	});

	test('gives the declared servers in suite order and none for an empty set', () => {
		expect.assertions(2);

		const { set: declared } = selectServers('Case a', ALL, ['tracker', 'docs', 'tracker']);
		const { set: empty } = selectServers('Case a', ALL, []);

		expect(declared).toStrictEqual([docs, tracker]);
		expect(empty).toStrictEqual([]);
	});

	test('rejects a server that the suite does not have', () => {
		expect.assertions(1);

		expect(() => selectServers('Case a', ALL, ['calendar'])).toThrow(
			new UnknownServerError('Case a', 'calendar'),
		);
	});
});
