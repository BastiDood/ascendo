import { describe, expect, test } from 'vitest';

import { CaseCycleError, CaseReferenceError, linkCases, type CaseLink } from './cases/links.ts';

interface Root {
	readonly after?: never;
}

type Link = CaseLink<Root>;

describe(linkCases, () => {
	test('builds each Case once after the Case that it follows', () => {
		expect.assertions(2);

		const built: string[] = [];
		const paths = linkCases<Root, Link, string>(
			{
				begin({ id }) {
					built.push(id);
					return id;
				},
				follow({ id }, before) {
					built.push(id);
					return `${before} -> ${id}`;
				},
			},
			[
				{ id: 'refund/yes', start: { after: 'refund/ask' } },
				{ id: 'refund/no', start: { after: 'refund/ask' } },
				{ id: 'refund/ask', start: {} },
			],
		);

		expect(paths).toStrictEqual([
			'refund/ask -> refund/yes',
			'refund/ask -> refund/no',
			'refund/ask',
		]);
		expect(built).toStrictEqual(['refund/ask', 'refund/yes', 'refund/no']);
	});

	test('names the Case with an unknown reference', () => {
		expect.assertions(1);

		expect(() => link([{ id: 'refund/yes', start: { after: 'refund/aks' } }])).toThrow(
			new CaseReferenceError('refund/yes', 'refund/aks'),
		);
	});

	test('names only the Cases of a cycle in their order', () => {
		expect.assertions(1);

		expect(() =>
			link([
				{ id: 'start', start: { after: 'a' } },
				{ id: 'a', start: { after: 'b' } },
				{ id: 'b', start: { after: 'a' } },
			]),
		).toThrow(new CaseCycleError(['a', 'b', 'a']));
	});
});

function link(cases: readonly Link[]) {
	return linkCases<Root, Link, string>({ begin: ({ id }) => id, follow: ({ id }) => id }, cases);
}
