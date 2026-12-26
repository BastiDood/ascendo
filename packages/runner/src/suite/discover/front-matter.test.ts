import { describe, expect, test } from 'vitest';

import { parsePrompt } from './parse/index.ts';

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

	test('rejects plugins and servers in a case with `after`', () => {
		expect.assertions(2);

		const continued = { role: 'target', after: 'intake/greet' };

		expect(() => parsePrompt({ ...continued, session: { plugins: ['reviews'] } })).toThrow(
			'A Case with `after` takes its `session` from the root Case.',
		);
		expect(() => parsePrompt({ ...continued, session: { servers: [] } })).toThrow(
			'A Case with `after` takes its `session` from the root Case.',
		);
	});
});

test('an empty list of Triggers stays distinct from an omitted one', () => {
	expect.assertions(1);

	const { triggers } = parsePrompt({ role: 'target', triggers: { skills: [] } });
	expect(triggers).toStrictEqual({ skills: [] });
});
