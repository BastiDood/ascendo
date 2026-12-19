import { describe, expect, test } from 'vitest';

import { groupServerFiles } from './servers.ts';

describe('server grouping', () => {
	test('pairs each manifest with the handler of the same server and tool in name order', () => {
		expect.assertions(1);
		const paths = ['tracker/search', 'docs/search', 'tracker/get'].flatMap(path => [
			`+servers/${path}/+handler.ts`,
			`+servers/${path}/+tool.ts`,
		]);
		const servers = groupServerFiles([
			...paths,
			'+servers/tracker/+schema.ts',
			'+servers/tracker/+schema.sql',
			'+servers/tracker/+resources.ts',
			'+servers/tracker/types.d.ts',
			'+servers/tracker/get.test.ts',
			'+servers/docs/_shared/+handler.ts',
			'+servers/_private/get/+tool.ts',
			'+servers/docs/+reserved.ts',
			'+servers/docs/_helper.ts',
		]);
		expect(servers).toStrictEqual([
			{
				id: 'docs',
				tools: [
					{
						name: 'search',
						manifest: '+servers/docs/search/+tool.ts',
						handler: '+servers/docs/search/+handler.ts',
					},
				],
			},
			{
				id: 'tracker',
				schema: '+servers/tracker/+schema.ts',
				sql: '+servers/tracker/+schema.sql',
				resources: '+servers/tracker/+resources.ts',
				tools: [
					{
						name: 'get',
						manifest: '+servers/tracker/get/+tool.ts',
						handler: '+servers/tracker/get/+handler.ts',
					},
					{
						name: 'search',
						manifest: '+servers/tracker/search/+tool.ts',
						handler: '+servers/tracker/search/+handler.ts',
					},
				],
			},
		]);
	});

	test('rejects a missing half of a tool and a public module outside a tool directory', () => {
		expect.assertions(3);
		expect(() => groupServerFiles(['+servers/docs/search/+tool.ts'])).toThrow(
			'search/+handler.ts',
		);
		expect(() => groupServerFiles(['+servers/docs/search/+handler.ts'])).toThrow(
			'search/+tool.ts',
		);
		expect(() => groupServerFiles(['+servers/docs/search.ts'])).toThrow('search.ts');
	});
});
