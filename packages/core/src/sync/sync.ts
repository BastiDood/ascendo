import { glob, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { sum } from 'd3-array';

import { prepareArtifacts } from '#artifacts.ts';
import { toPosix } from '#posix.ts';
import { assertSuiteDirectory } from '#suite/directory.ts';

import { OUTPUT, planServers } from './plan.ts';
import { renderServers } from './render.ts';
import { parseImports, toSpecifier } from './specifier.ts';

export interface SyncOptions {
	/** Project directory, which contains `package.json`. */
	readonly root: string;
	/** Suite directory. */
	readonly suite: string;
}

/**
 * Globs `<suite>/+servers/*\/*.ts`, reads the `imports` field of `<root>/package.json`, and writes
 * `<root>/.ascendo/local/types/servers.d.ts`. Fails when `suite` is not a directory, so that a wrong path
 * cannot overwrite the declaration file with no servers.
 */
export async function sync({ root, suite }: SyncOptions) {
	await assertSuiteDirectory(suite);

	const [paths, imports] = await Promise.all([
		listServerFiles(suite),
		readImports(join(root, 'package.json')),
	]);
	const servers = planServers(imports, root, paths);

	const config = toSpecifier({
		imports,
		file: toPosix(relative(root, join(suite, '+config.ts'))),
		from: toPosix(dirname(OUTPUT)),
	});
	const output = join(root, OUTPUT);
	await prepareArtifacts(root);
	await mkdir(dirname(output), { recursive: true });
	await writeFile(output, renderServers(config, servers));

	const tools = sum(servers, ({ tools: { length } }) => length);
	return { output, servers: servers.length, tools };
}

async function listServerFiles(suite: string) {
	return await Array.fromAsync(glob('+servers/*/*.ts', { cwd: suite }), path =>
		join(suite, path),
	);
}

async function readImports(manifest: string) {
	const { href } = pathToFileURL(manifest);
	const namespace: unknown = await import(href, { with: { type: 'json' } });
	return parseImports(namespace);
}
