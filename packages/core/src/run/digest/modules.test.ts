import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, test } from 'vitest';

import { ModuleGraph } from './modules.ts';

const SUITE = resolve('evals');

describe(ModuleGraph, () => {
	test('reaches the suite modules that the paths import, apart from the paths', () => {
		expect.assertions(2);

		const graph = new ModuleGraph(SUITE);
		graph.record(urlOf('+servers/tracker/create.ts'), urlOf('_shared/dates.ts'));
		graph.record(urlOf('+servers/tracker/create.ts'), urlOf('+servers/tracker/_query.ts'));
		graph.record(urlOf('_shared/dates.ts'), urlOf('_shared/zones.ts'));
		graph.record(urlOf('_shared/zones.ts'), urlOf('_shared/dates.ts'));
		graph.record(urlOf('+cases/stale/+world.ts'), urlOf('_shared/fixtures.ts'));

		expect(graph.importsBeyond(SUITE, ['+servers'])).toStrictEqual([
			'_shared/dates.ts',
			'_shared/zones.ts',
		]);
		expect(graph.importsBeyond(join(SUITE, '+cases/stale'), ['+world.ts'])).toStrictEqual([
			'../../_shared/fixtures.ts',
		]);
	});

	test('leaves out project code, packages, and built-ins', () => {
		expect.assertions(1);

		const graph = new ModuleGraph(SUITE);
		const { href: project } = pathToFileURL(resolve('src/parse.ts'));
		graph.record(urlOf('+servers/tracker/create.ts'), project);
		graph.record(urlOf('+servers/tracker/create.ts'), 'node:fs');

		expect(graph.importsBeyond(SUITE, ['+servers'])).toStrictEqual([]);
	});
});

function urlOf(path: string) {
	const { href } = pathToFileURL(join(SUITE, path));
	return href;
}
