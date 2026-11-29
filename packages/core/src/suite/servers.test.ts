import { describe, expect, test } from 'vitest';

import { groupPluginServerFiles, groupServerFiles } from './servers.ts';

describe('server grouping', () => {
	test('groups tools, the schema, and the schema script by server, sorted by name', () => {
		expect.assertions(1);

		const servers = groupServerFiles([
			'evals/servers/tracker/search_issues.ts',
			'evals/servers/github/get_pr.ts',
			'evals/servers/tracker/+schema.ts',
			'evals/servers/tracker/+schema.sql',
			'evals/servers/tracker/get_issue.ts',
		]);

		expect(servers).toStrictEqual([
			{
				id: 'github',
				tools: [{ name: 'get_pr', file: 'evals/servers/github/get_pr.ts' }],
			},
			{
				id: 'tracker',
				schema: 'evals/servers/tracker/+schema.ts',
				sql: 'evals/servers/tracker/+schema.sql',
				tools: [
					{ name: 'get_issue', file: 'evals/servers/tracker/get_issue.ts' },
					{ name: 'search_issues', file: 'evals/servers/tracker/search_issues.ts' },
				],
			},
		]);
	});

	test('ignores private files, other framework files, tests, and declarations', () => {
		expect.assertions(1);

		const servers = groupServerFiles([
			'evals/servers/tracker/_helpers.ts',
			'evals/servers/tracker/+other.ts',
			'evals/servers/tracker/get_issue.test.ts',
			'evals/servers/tracker/types.d.ts',
			'evals/servers/_shared/util.ts',
			'evals/servers/tracker/get_issue.ts',
		]);

		expect(servers).toStrictEqual([
			{
				id: 'tracker',
				tools: [{ name: 'get_issue', file: 'evals/servers/tracker/get_issue.ts' }],
			},
		]);
	});
});

describe('plugin server grouping', () => {
	test('names each fake as Claude Code names the server of its plugin', () => {
		expect.assertions(1);

		const servers = groupPluginServerFiles([
			'evals/plugins/reviews/tracker/get_issue.ts',
			'evals/plugins/reviews/tracker/+schema.ts',
			'evals/plugins/_shared/tracker/util.ts',
		]);

		expect(servers).toStrictEqual([
			{
				id: 'plugin:reviews:tracker',
				plugin: 'reviews',
				schema: 'evals/plugins/reviews/tracker/+schema.ts',
				tools: [{ name: 'get_issue', file: 'evals/plugins/reviews/tracker/get_issue.ts' }],
			},
		]);
	});
});
