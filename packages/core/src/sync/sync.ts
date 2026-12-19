import { glob, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

import { sum } from 'd3-array';

import { prepareArtifacts } from '#artifacts.ts';
import { toPosix } from '#posix.ts';
import { assertSuiteDirectory } from '#suite/directory.ts';
import { SERVER_FILES } from '#suite/servers.ts';

import { OUTPUT, planServers } from './plan.ts';
import { renderServers } from './render.ts';
import { parseImports, toSpecifier } from './specifier.ts';

export interface SyncOptions {
	/** Project directory, which contains `package.json`. */
	readonly root: string;
	/** Suite directory. */
	readonly suite: string;
}

/** Generate the registry from paths without executing Suite modules. */
export async function sync({ root, suite }: SyncOptions) {
	await assertSuiteDirectory(suite);

	const [paths, imports] = await Promise.all([
		Array.fromAsync(glob(SERVER_FILES, { cwd: suite }), toPosix),
		readImports(join(root, 'package.json')),
	]);

	const config = toSpecifier({
		imports,
		file: toPosix(relative(root, join(suite, '+config.ts'))),
		from: toPosix(dirname(OUTPUT)),
	});
	const servers = planServers(imports, root, suite, paths);
	const source = renderServers(config, servers);
	const output = join(root, OUTPUT);
	await prepareArtifacts(root);
	await mkdir(dirname(output), { recursive: true });
	await writeFile(output, source);

	const tools = sum(servers, ({ tools: { length } }) => length);
	return { output, servers: servers.length, tools };
}

async function readImports(manifest: string) {
	const { href } = pathToFileURL(manifest);
	const namespace: unknown = await import(href, { with: { type: 'json' } });
	return parseImports(namespace);
}
