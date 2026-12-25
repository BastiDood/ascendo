import { describe, expect, test } from 'vitest';

import { parsePrompt, parseTurn } from './parse.ts';

describe('front matter of a case', () => {
	test('lets a root case set its plugins and servers', () => {
		expect.assertions(1);

		expect(
			parsePrompt({
				role: 'target',
				session: { plugins: ['reviews'], servers: [] },
			}),
		).toStrictEqual({
			role: 'target',
			triggers: {},
			grader: {},
			judge: {},
			session: { plugins: ['reviews'], servers: [] },
		});
	});

	test('rejects plugins and servers in a case that continues a turn', () => {
		expect.assertions(2);

		const continued = { role: 'target', after: 'intake/greet' };

		expect(() => parsePrompt({ ...continued, session: { plugins: ['reviews'] } })).toThrow(
			'A continuation inherits its session from the Turn.',
		);
		expect(() => parsePrompt({ ...continued, session: { servers: [] } })).toThrow(
			'A continuation inherits its session from the Turn.',
		);
	});
});

describe('front matter of a turn', () => {
	test('rejects plugins and servers in a child turn', () => {
		expect.assertions(3);

		expect(parseTurn({ session: { servers: ['docs'] } })).toStrictEqual({
			triggers: {},
			session: { servers: ['docs'] },
		});
		expect(() => parseTurn({ after: 'greet', session: { plugins: ['reviews'] } })).toThrow(
			'A continuation inherits its session from the Turn.',
		);
		expect(() => parseTurn({ after: 'greet', session: { servers: ['docs'] } })).toThrow(
			'A continuation inherits its session from the Turn.',
		);
	});
});

test('an empty list of Triggers stays distinct from an omitted one', () => {
	expect.assertions(1);

	const { triggers } = parseTurn({ triggers: { skills: [] } });
	expect(triggers).toStrictEqual({ skills: [] });
});
