import { resolve } from 'node:path';

import { describe, expect, test } from 'vitest';

import { planServers } from './plan.ts';
import { parseImports } from './specifier.ts';

const ROOT = resolve('/project');

const SUITE = resolve(ROOT, 'evals');

describe('server planning', () => {
	test('resolves schema and Tool modules through a subpath import or relative to the generated file', () => {
		expect.assertions(4);
		const imports = parseImports({ default: { imports: { '#evals/*': './evals/*' } } });
		const servers = [
			'+servers/tracker/+schema.ts',
			'+servers/tracker/get/+tool.ts',
			'+servers/tracker/get/+handler.ts',
		];
		const [mapped] = planServers(imports, ROOT, SUITE, servers);
		expect(mapped?.schema).toBe('#evals/+servers/tracker/+schema.ts');
		expect(mapped?.tools[0]?.specifier).toBe('#evals/+servers/tracker/get/+tool.ts');
		const [relative] = planServers([], ROOT, SUITE, servers);
		expect(relative?.tools[0]?.specifier).toBe('../../../evals/+servers/tracker/get/+tool.ts');
		expect(relative?.schema).toBe('../../../evals/+servers/tracker/+schema.ts');
	});
});
