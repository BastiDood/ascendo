import { glob, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { locks } from 'node:worker_threads';

import { toPosix } from '@ascendo/adapter/paths';
import { sum } from 'd3-array';

import { prepareArtifacts } from '#artifacts.ts';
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
	await locks.request(output, async () => {
		await prepareArtifacts(root);
		await mkdir(dirname(output), { recursive: true });
		// Concurrent syncs can generate different declarations for the same project.
		const staged = `${output}.${crypto.randomUUID()}.tmp`;

		try {
			await writeFile(staged, source, { flag: 'wx' });
			await rename(staged, output);
		} finally {
			await rm(staged, { force: true });
		}
	});
	const tools = sum(servers, ({ tools: { length } }) => length);
	return { output, servers: servers.length, tools };
}

async function readImports(manifest: string) {
	const namespace: unknown = JSON.parse(await readFile(manifest, 'utf8'));
	return parseImports(namespace);
}
