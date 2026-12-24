import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, test } from 'vitest';

import { hashFile } from './hash.ts';
import { ModuleGraph } from './modules.ts';

const SUITE = resolve('evals');
const HANDLER = '+servers/docs/search/+handler.ts';
const MANIFEST = '+servers/docs/search/+tool.ts';

describe(ModuleGraph, () => {
	test('hashes only the loaded view of a source buffer', () => {
		expect.assertions(1);

		const graph = new ModuleGraph(SUITE);
		const buffer = new TextEncoder().encode('xexport default handler;y');
		graph.loaded(urlOf(HANDLER), buffer.subarray(1, -1));

		const { loaded } = graph.dependencies(SUITE, ['+servers/docs']);

		expect(loaded.get(join(SUITE, HANDLER))).toBe(
			hashFile(new TextEncoder().encode('export default handler;')),
		);
	});

	test('follows the resolved entry of a linked World and its imports', () => {
		expect.assertions(3);

		const graph = new ModuleGraph(SUITE);
		const entry = '+cases/linked/+world.ts';
		const target = '_shared/world.ts';
		graph.record({ specifier: urlOf(entry), imported: urlOf(target) });
		graph.loaded(urlOf(target), 'export default {};');
		record(graph, target, '_shared/data.ts');

		const directory = join(SUITE, '+cases/linked');
		const { external, loaded } = graph.dependencies(directory, ['+world.ts']);
		expect(loaded.get(join(SUITE, entry))).toBe(hashFile(Buffer.from('export default {};')));
		expect(external).toStrictEqual([join(SUITE, '_shared/data.ts'), join(SUITE, target)]);
		expect(graph.importsBeyond(directory, '+world.ts')).toBe(external);
	});

	test('import targets matter independently of discovery order', () => {
		expect.assertions(3);

		const original = new ModuleGraph(SUITE);
		const redirected = new ModuleGraph(SUITE);
		const reordered = new ModuleGraph(SUITE);
		const importer = urlOf(HANDLER);
		const open = urlOf('_shared/open.ts');
		const closed = urlOf('_shared/closed.ts');

		original.record({ importer, specifier: '#first', imported: open });
		original.record({ importer, specifier: '#second', imported: closed });
		reordered.record({ importer, specifier: '#second', imported: closed });
		reordered.record({ importer, specifier: '#first', imported: open });
		redirected.record({ importer, specifier: '#first', imported: closed });
		redirected.record({ importer, specifier: '#second', imported: open });

		const { external: before, resolutions: first } = original.dependencies(SUITE, [
			'+servers/docs',
		]);
		const { external: after, resolutions: second } = redirected.dependencies(SUITE, [
			'+servers/docs',
		]);

		expect(before).toStrictEqual(after);
		expect(first).not.toStrictEqual(second);
		const { resolutions } = reordered.dependencies(SUITE, ['+servers/docs']);
		expect(resolutions).toStrictEqual(first);
	});

	test('distinguishes module URLs that name the same file', () => {
		expect.assertions(2);

		const graph = new ModuleGraph(SUITE);
		const importer = urlOf(HANDLER);
		const file = urlOf('_shared/data.ts');

		for (const suffix of ['?first', '?second', '?second#section']) {
			graph.record({ importer, specifier: '#data', imported: file + suffix });
		}

		const { external, resolutions } = graph.dependencies(SUITE, ['+servers/docs']);
		expect(external).toStrictEqual([join(SUITE, '_shared/data.ts')]);
		expect(resolutions).toHaveLength(3);
	});

	test('keeps dependencies of the resource catalog even without a tool import', () => {
		expect.assertions(1);

		const graph = new ModuleGraph(SUITE);
		record(graph, '+servers/docs/+resources.ts', '+servers/docs/_shared/read.ts');
		record(graph, '+servers/docs/_shared/read.ts', '_shared/article.md');
		record(graph, '+servers/docs/+resources.ts', '../src/catalog.json');
		record(graph, '+servers/other/+resources.ts', '_shared/other.md');

		const { external } = graph.dependencies(SUITE, ['+servers/docs']);

		expect(external).toStrictEqual([
			join(SUITE, '_shared/article.md'),
			join(SUITE, '../src/catalog.json'),
		]);
	});

	test('follows a handler through its Tool manifest to shared schema dependencies', () => {
		expect.assertions(3);
		const graph = new ModuleGraph(SUITE);
		graph.record({
			specifier: './+tool.ts',
			importer: urlOf(HANDLER),
			imported: urlOf(MANIFEST),
		});
		record(graph, MANIFEST, '_shared/schema.ts');
		record(graph, '_shared/schema.ts', '_shared/constants.ts');
		record(graph, HANDLER, '_shared/query.ts');

		const { external, resolutions } = graph.dependencies(SUITE, ['+servers/docs']);
		expect(external).toStrictEqual(
			['constants', 'query', 'schema'].map(name => join(SUITE, '_shared', `${name}.ts`)),
		);
		expect(resolutions).toHaveLength(4);

		const { external: schemas } = graph.dependencies(SUITE, [MANIFEST]);
		expect(schemas).toStrictEqual([
			join(SUITE, '_shared/constants.ts'),
			join(SUITE, '_shared/schema.ts'),
		]);
	});

	test('reaches the suite modules that the paths import, apart from the paths', () => {
		expect.assertions(2);

		const graph = new ModuleGraph(SUITE);
		record(graph, '+servers/tracker/create/+tool.ts', '_shared/dates.ts');
		record(graph, '+servers/tracker/create/+tool.ts', '+servers/tracker/_query.ts');
		record(graph, '_shared/dates.ts', '_shared/zones.ts');
		record(graph, '_shared/zones.ts', '_shared/dates.ts');
		record(graph, '+cases/stale/+world.ts', '_shared/fixtures.ts');

		const { external } = graph.dependencies(SUITE, ['+servers']);

		expect(external).toStrictEqual([
			join(SUITE, '_shared/dates.ts'),
			join(SUITE, '_shared/zones.ts'),
		]);

		const { external: world } = graph.dependencies(join(SUITE, '+cases/stale'), ['+world.ts']);
		expect(world).toStrictEqual([join(SUITE, '_shared/fixtures.ts')]);
	});

	test('follows project code outside the suite, also back into the suite', () => {
		expect.assertions(1);

		const graph = new ModuleGraph(SUITE);
		record(graph, '+servers/tracker/create/+tool.ts', '../src/parse.ts');
		record(graph, '../src/parse.ts', '_shared/dates.ts');

		const { external } = graph.dependencies(SUITE, ['+servers']);

		expect(external).toStrictEqual([
			join(SUITE, '_shared/dates.ts'),
			join(SUITE, '../src/parse.ts'),
		]);
	});

	test('leaves out packages, built-ins, and a linked package of Ascendo', () => {
		expect.assertions(1);

		const graph = new ModuleGraph(SUITE);
		const importer = urlOf('+servers/tracker/create/+tool.ts');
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

		const { external } = graph.dependencies(SUITE, ['+servers']);
		expect(external).toStrictEqual([]);
	});
});

function record(graph: ModuleGraph, importer: string, imported: string) {
	graph.record({ specifier: imported, importer: urlOf(importer), imported: urlOf(imported) });
}

function urlOf(path: string) {
	const { href } = pathToFileURL(join(SUITE, path));
	return href;
}
