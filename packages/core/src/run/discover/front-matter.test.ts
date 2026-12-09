import { describe, expect, test } from 'vitest';

import { PromptFrontMatter, TurnFrontMatter } from './parse.ts';

describe('front matter of a case', () => {
	test('lets a root case set its plugins and servers', () => {
		expect.assertions(1);

		expect(
			PromptFrontMatter.parse({ role: 'target', plugins: ['reviews'], servers: [] }),
		).toStrictEqual({ role: 'target', triggers: [], plugins: ['reviews'], servers: [] });
	});

	test('reads a trigger whose name holds its own colon', () => {
		expect.assertions(1);

		const { triggers } = PromptFrontMatter.parse({
			role: 'target',
			triggers: ['probe:git:push'],
		});

		expect(triggers).toStrictEqual([{ plugin: 'probe', name: 'git:push' }]);
	});

	test.for(['triage', ':triage', 'probe:'])(
		'rejects the trigger %s without a plugin and a name',
		trigger => {
			expect.assertions(1);

			expect(() => PromptFrontMatter.parse({ role: 'target', triggers: [trigger] })).toThrow(
				'Expected <plugin>:<name>.',
			);
		},
	);

	test('rejects plugins and servers in a case that continues a turn', () => {
		expect.assertions(2);

		const continued = { role: 'target', after: 'intake/greet' };

		expect(() => PromptFrontMatter.parse({ ...continued, plugins: ['reviews'] })).toThrow(
			'A session that continues a turn inherits plugins from the turn.',
		);
		expect(() => PromptFrontMatter.parse({ ...continued, servers: [] })).toThrow(
			'A session that continues a turn inherits servers from the turn.',
		);
	});
});

describe('front matter of a turn', () => {
	test('rejects plugins and servers in a child turn', () => {
		expect.assertions(3);

		expect(TurnFrontMatter.parse({ servers: ['docs'] })).toStrictEqual({ servers: ['docs'] });
		expect(() => TurnFrontMatter.parse({ after: 'greet', plugins: ['reviews'] })).toThrow(
			'A session that continues a turn inherits plugins from the turn.',
		);
		expect(() => TurnFrontMatter.parse({ after: 'greet', servers: ['docs'] })).toThrow(
			'A session that continues a turn inherits servers from the turn.',
		);
	});
});
