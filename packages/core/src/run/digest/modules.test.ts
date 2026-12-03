import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, test } from 'vitest';

import { ModuleGraph } from './modules.ts';

const SUITE = resolve('evals');

describe(ModuleGraph, () => {
	test('reaches the suite modules that the paths import, apart from the paths', () => {
		expect.assertions(2);

		const graph = new ModuleGraph(SUITE);
		record(graph, '+servers/tracker/create.ts', '_shared/dates.ts');
		record(graph, '+servers/tracker/create.ts', '+servers/tracker/_query.ts');
		record(graph, '_shared/dates.ts', '_shared/zones.ts');
		record(graph, '_shared/zones.ts', '_shared/dates.ts');
		record(graph, '+cases/stale/+world.ts', '_shared/fixtures.ts');

		expect(graph.importsBeyond(SUITE, ['+servers'])).toStrictEqual([
			'_shared/dates.ts',
			'_shared/zones.ts',
		]);
		expect(graph.importsBeyond(join(SUITE, '+cases/stale'), ['+world.ts'])).toStrictEqual([
			'../../_shared/fixtures.ts',
		]);
	});

	test('follows project code outside the suite, also back into the suite', () => {
		expect.assertions(1);

		const graph = new ModuleGraph(SUITE);
		record(graph, '+servers/tracker/create.ts', '../src/parse.ts');
		record(graph, '../src/parse.ts', '_shared/dates.ts');

		expect(graph.importsBeyond(SUITE, ['+servers'])).toStrictEqual([
			'../src/parse.ts',
			'_shared/dates.ts',
		]);
	});

	test('leaves out packages, built-ins, and a linked package of Ascendo', () => {
		expect.assertions(1);

		const graph = new ModuleGraph(SUITE);
		const importer = urlOf('+servers/tracker/create.ts');
		graph.record({ specifier: 'node:fs', importer, imported: 'node:fs' });
		graph.record({
			specifier: 'zod',
			importer,
			imported: urlOf('../node_modules/zod/index.js'),
		});
		graph.record({
			specifier: '@ascendo/core',
			importer,
			imported: urlOf('../../ascendo/packages/core/src/index.ts'),
		});

		expect(graph.importsBeyond(SUITE, ['+servers'])).toStrictEqual([]);
	});
});

function record(graph: ModuleGraph, importer: string, imported: string) {
	graph.record({ specifier: imported, importer: urlOf(importer), imported: urlOf(imported) });
}

function urlOf(path: string) {
	const { href } = pathToFileURL(join(SUITE, path));
	return href;
}
