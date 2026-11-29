import { resolve } from 'node:path';

import { describe, expect, test } from 'vitest';

import { planServers } from './plan.ts';
import { parseImports } from './specifier.ts';

const ROOT = resolve('/project');

describe('server planning', () => {
	test('resolves schema and tool modules through subpath imports', () => {
		expect.assertions(1);

		const imports = parseImports({ default: { imports: { '#evals/*': './evals/*' } } });
		const servers = planServers(imports, ROOT, {
			servers: [
				resolve(ROOT, 'evals/servers/tracker/get_issue.ts'),
				resolve(ROOT, 'evals/servers/tracker/+schema.ts'),
			],
			plugins: [resolve(ROOT, 'evals/plugins/reviews/github/get_pr.ts')],
		});

		expect(servers).toStrictEqual([
			{
				id: 'tracker',
				schema: '#evals/servers/tracker/+schema.ts',
				tools: [{ name: 'get_issue', specifier: '#evals/servers/tracker/get_issue.ts' }],
			},
			{
				id: 'plugin:reviews:github',
				tools: [{ name: 'get_pr', specifier: '#evals/plugins/reviews/github/get_pr.ts' }],
			},
		]);
	});

	test('omits the schema of a server without one and falls back to relative paths', () => {
		expect.assertions(1);

		const servers = planServers([], ROOT, {
			servers: [resolve(ROOT, 'evals/servers/clock/now.ts')],
			plugins: [],
		});

		expect(servers).toStrictEqual([
			{
				id: 'clock',
				tools: [{ name: 'now', specifier: '../../../evals/servers/clock/now.ts' }],
			},
		]);
	});
});
