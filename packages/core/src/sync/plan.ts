import { posix, relative } from 'node:path';

import { toPosix } from '#posix.ts';
import { groupPluginServerFiles, groupServerFiles } from '#suite/servers.ts';

import type { ServerModules } from './render.ts';
import { toSpecifier, type SubpathImport } from './specifier.ts';

/** POSIX path of the declaration file, relative to the project root. */
export const OUTPUT = '.ascendo/local/types/servers.d.ts';

const FROM = posix.dirname(OUTPUT);

/** The module paths of the user servers and of the fakes of plugin servers. */
export interface ServerPaths {
	readonly servers: readonly string[];
	readonly plugins: readonly string[];
}

/**
 * Resolves the schema and tool modules of each server to the specifiers that the declaration file
 * imports. `paths` are the module paths inside the project `root`.
 */
export function planServers(
	imports: readonly SubpathImport[],
	root: string,
	{ servers, plugins }: ServerPaths,
) {
	const grouped = [
		...groupServerFiles(inRoot(root, servers)),
		...groupPluginServerFiles(inRoot(root, plugins)),
	];

	return grouped.map(({ id, schema, tools }) => {
		const modules = tools.map(({ name, file }) => ({
			name,
			specifier: toSpecifier({ imports, file, from: FROM }),
		}));

		const server: ServerModules = { id, tools: modules };
		if (typeof schema !== 'undefined') {
			server.schema = toSpecifier({ imports, file: schema, from: FROM });
		}

		return server;
	});
}

/** POSIX paths relative to the project root, as the specifiers name them. */
function inRoot(root: string, paths: readonly string[]) {
	return paths.map(path => toPosix(relative(root, path)));
}
