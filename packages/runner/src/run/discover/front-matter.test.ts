import { describe, expect, test } from 'vitest';

import { PromptFrontMatter, TurnFrontMatter } from './parse.ts';

describe('front matter of a case', () => {
	test('lets a root case set its plugins and servers', () => {
		expect.assertions(1);

		expect(
			PromptFrontMatter.parse({
				role: 'target',
				session: { plugins: ['reviews'], servers: [] },
			}),
		).toStrictEqual({
			role: 'target',
			triggers: { skills: [], agents: [] },
			grader: {},
			judge: {},
			session: { plugins: ['reviews'], servers: [] },
		});
	});

	test('rejects plugins and servers in a case that continues a turn', () => {
		expect.assertions(2);

		const continued = { role: 'target', after: 'intake/greet' };

		expect(() =>
			PromptFrontMatter.parse({ ...continued, session: { plugins: ['reviews'] } }),
		).toThrow('A continuation inherits its session from the Turn.');
		expect(() => PromptFrontMatter.parse({ ...continued, session: { servers: [] } })).toThrow(
			'A continuation inherits its session from the Turn.',
		);
	});
});

describe('front matter of a turn', () => {
	test('rejects plugins and servers in a child turn', () => {
		expect.assertions(3);

		expect(TurnFrontMatter.parse({ session: { servers: ['docs'] } })).toStrictEqual({
			session: { servers: ['docs'] },
		});
		expect(() =>
			TurnFrontMatter.parse({ after: 'greet', session: { plugins: ['reviews'] } }),
		).toThrow('A continuation inherits its session from the Turn.');
		expect(() =>
			TurnFrontMatter.parse({ after: 'greet', session: { servers: ['docs'] } }),
		).toThrow('A continuation inherits its session from the Turn.');
	});
});
