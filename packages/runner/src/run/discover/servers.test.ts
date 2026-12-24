import { and, database, measured, metric, not, or, threshold } from '@ascendo/core/presets';
import { describe, expect, test } from 'vitest';

import { AssertionModule, GraderModule, parseSuiteFile } from './parse.ts';
import {
	checkGraderDatabases,
	GraderServerError,
	selectServers,
	UnknownServerError,
} from './servers.ts';

const docs = { id: 'docs' };
const mail = { id: 'mail' };
const tracker = { id: 'tracker' };
const SUITE = [docs, mail, tracker];
const ALL = { suite: SUITE, set: SUITE };

test('a skipped branch still requires its databases in the inherited Server Set', () => {
	expect.assertions(2);

	const source = metric({ docs: database('docs'), mail: database('mail') }, () =>
		measured(1, 'Delivered'),
	);
	const check = or(and(), not(threshold(source, 1)));
	const id = 'delivery.ts';
	const { default: grader } = parseSuiteFile(id, () =>
		AssertionModule.parse({ default: { check } }),
	);
	const graders = [{ id, grader }];
	const world = [{ server: docs }];

	expect(() => checkGraderDatabases('Turn `chat/reply`', { graders, world })).toThrow(
		'Grader `delivery.ts` requires Fake Server `mail` outside the Server Set of Turn `chat/reply`.',
	);

	const { default: direct } = parseSuiteFile(id, () =>
		GraderModule.parse({ default: { check: source } }),
	);
	expect(() =>
		checkGraderDatabases('Case `delivery`', { graders: [{ id, grader: direct }], world }),
	).toThrow(GraderServerError);
});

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
