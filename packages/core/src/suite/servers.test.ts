import { describe, expect, test } from 'vitest';

import { groupServerFiles } from './servers.ts';

describe('server grouping', () => {
	test('groups tools, schema files, and a resource catalog by server', () => {
		expect.assertions(1);

		const servers = groupServerFiles([
			'evals/+servers/tracker/search_issues.ts',
			'evals/+servers/github/get_pr.ts',
			'evals/+servers/tracker/+schema.ts',
			'evals/+servers/tracker/+schema.sql',
			'evals/+servers/tracker/+resources.ts',
			'evals/+servers/tracker/get_issue.ts',
		]);

		expect(servers).toStrictEqual([
			{
				id: 'github',
				tools: [{ name: 'get_pr', file: 'evals/+servers/github/get_pr.ts' }],
			},
			{
				id: 'tracker',
				schema: 'evals/+servers/tracker/+schema.ts',
				sql: 'evals/+servers/tracker/+schema.sql',
				resources: 'evals/+servers/tracker/+resources.ts',
				tools: [
					{ name: 'get_issue', file: 'evals/+servers/tracker/get_issue.ts' },
					{ name: 'search_issues', file: 'evals/+servers/tracker/search_issues.ts' },
				],
			},
		]);
	});

	test('ignores private files, other framework files, tests, and declarations', () => {
		expect.assertions(1);

		const servers = groupServerFiles([
			'evals/+servers/tracker/_helpers.ts',
			'evals/+servers/tracker/+other.ts',
			'evals/+servers/tracker/get_issue.test.ts',
			'evals/+servers/tracker/types.d.ts',
			'evals/+servers/_shared/util.ts',
			'evals/+servers/tracker/get_issue.ts',
		]);

		expect(servers).toStrictEqual([
			{
				id: 'tracker',
				tools: [{ name: 'get_issue', file: 'evals/+servers/tracker/get_issue.ts' }],
			},
		]);
	});
});
