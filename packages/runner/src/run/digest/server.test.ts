import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { create } from 'node:vfs';

import { expect, test } from 'vitest';

import { digestDatabase, digestServer } from './index.ts';
import { ModuleGraph } from './modules.ts';
import { serverDigests } from './server.ts';

const SUITE = resolve('evals');
const ROOT = '+servers/docs';
const SEARCH = '+servers/docs/search/+handler.ts';
const READ = '+servers/docs/read/+handler.ts';
const MANIFEST = '+servers/docs/search/+tool.ts';
const RESOURCE = '+servers/docs/+resources.ts';
const PRIVATE = '+servers/docs/search/helper.ts';
const EXTERNAL = '_shared/fixture.ts';
const SHARED = '+servers/docs/_shared/fixture.ts';
const READ_MANIFEST = '+servers/docs/read/+tool.ts';
const TOOLS = [
	{ name: 'search', handler: SEARCH, manifest: MANIFEST },
	{ name: 'read', handler: READ, manifest: READ_MANIFEST },
];

test('includes the database adapter and its effective settings in both Fake Server digests', async () => {
	expect.assertions(8);

	using fs = create();
	const suite = fs.mount();
	const directory = join(suite, ROOT);
	await mkdir(directory, { recursive: true });
	await writeFile(join(directory, '+schema.sql'), 'CREATE TABLE docs (title TEXT);');
	const graph = new ModuleGraph(suite);
	const adapter = { id: 'sqlite' };
	const updated = { id: 'sqlite', settings: {}, version: 'other' };
	const digest = digestServer.bind(null, graph, suite, { id: 'docs', tools: [] });
	const [raw, first, repeated, other, tuned] = await Promise.all([
		digest({ catalog: [], database: digestDatabase(void 0) }),
		digest({ catalog: [], database: digestDatabase(adapter) }),
		digest({ catalog: [], database: digestDatabase(updated) }),
		digest({ catalog: [], database: digestDatabase({ id: 'other' }) }),
		digest({
			catalog: [],
			database: digestDatabase({ id: 'sqlite', settings: { mode: 'strict' } }),
		}),
	]);

	for (const field of ['full', 'digest'] as const) {
		expect(first[field]).not.toBe(raw[field]);
		expect(repeated[field]).toBe(first[field]);
		expect(other[field]).not.toBe(first[field]);
		expect(tuned[field]).not.toBe(first[field]);
	}
});

test.for([SHARED, EXTERNAL])(
	'%s changes only the handlers that reach it through a cycle',
	fixture => {
		expect.assertions(4);
		const graph = new ModuleGraph(SUITE);
		link(graph, SEARCH, PRIVATE);
		link(graph, PRIVATE, fixture);
		link(graph, fixture, PRIVATE);
		const { common, handlers } = digests(graph);
		const { common: edited, handlers: next } = digests(graph, fixture);
		expect(edited).toBe(common);
		expect(next.get(SEARCH)).not.toBe(handlers.get(SEARCH));
		expect(next.get(READ)).toBe(handlers.get(READ));

		link(graph, READ, fixture);
		const { handlers: shared } = digests(graph);
		const { handlers: updated } = digests(graph, fixture);
		expect(updated.get(READ)).not.toBe(shared.get(READ));
	},
);

test.for([MANIFEST, RESOURCE, '+servers/docs/+schema.ts'])(
	'%s keeps a private transitive dependency in the Chain Key',
	root => {
		expect.assertions(1);
		const graph = new ModuleGraph(SUITE);
		link(graph, SEARCH, MANIFEST);
		link(graph, root, PRIVATE);
		link(graph, PRIVATE, EXTERNAL);
		const { common } = digests(graph);
		const { common: edited } = digests(graph, EXTERNAL);
		expect(edited).not.toBe(common);
	},
);

test('retargeting a handler import changes its digest even if both files remain private', () => {
	expect.assertions(2);
	const graph = new ModuleGraph(SUITE);
	link(graph, SEARCH, PRIVATE);
	const { common, handlers } = digests(graph);
	const redirected = new ModuleGraph(SUITE);
	link(redirected, SEARCH, SEARCH);
	const { common: edited, handlers: next } = digests(redirected);
	expect(edited).toBe(common);
	expect(next.get(SEARCH)).not.toBe(handlers.get(SEARCH));
});

function link(graph: ModuleGraph, from: string, to: string) {
	const { href: importer } = pathToFileURL(join(SUITE, from));
	const { href: imported } = pathToFileURL(join(SUITE, to));
	graph.record({
		importer,
		specifier: '#dependency',
		imported,
	});
}

function digests(graph: ModuleGraph, changed?: string) {
	const entries = [
		SEARCH,
		READ,
		MANIFEST,
		READ_MANIFEST,
		RESOURCE,
		'+servers/docs/+schema.ts',
		PRIVATE,
		SHARED,
		EXTERNAL,
	].map(path => ({
		path,
		hash: path === changed ? 'new' : 'old',
	}));
	return serverDigests(graph, ROOT, TOOLS, entries);
}
