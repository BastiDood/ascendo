import { glob, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { locks } from 'node:worker_threads';

import { toPosix } from '@ascendo/adapter/paths';
import { sum } from 'd3-array';

import { DEFAULT_SHARE, prepareArtifacts, type Share } from '#artifacts.ts';
import { StagedPath } from '#run/files.ts';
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
	/** What the team commits. */
	readonly share?: Share;
}

/** Generate the registry from paths without executing Suite modules. */
export async function sync({ root, suite, share = DEFAULT_SHARE }: SyncOptions) {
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
	const servers = planServers(root, suite, imports, paths);
	const source = renderServers(config, servers);
	const output = join(root, OUTPUT);
	await locks.request(output, async () => {
		await prepareArtifacts(root, share);
		await mkdir(dirname(output), { recursive: true });
		// Concurrent syncs can generate different declarations for the same project.
		await using staged = new StagedPath(`${output}.${crypto.randomUUID()}.tmp`);
		await writeFile(staged.path, source, { flag: 'wx' });
		await rename(staged.path, output);
	});
	const tools = sum(servers, ({ tools: { length } }) => length);
	return { output, servers: servers.length, tools };
}

async function readImports(manifest: string) {
	const value: unknown = JSON.parse(await readFile(manifest, 'utf8'));
	return parseImports(value);
}

export { SHARES } from '#artifacts.ts';
export type { Share };
