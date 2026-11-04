import { posix, relative, sep } from 'node:path';

import { groupServerFiles } from './layout.ts';
import type { ServerModules } from './render.ts';
import { toSpecifier, type SubpathImport } from './specifier.ts';

/** POSIX path of the declaration file, relative to the project root. */
export const OUTPUT = '.ascendo/types/servers.d.ts';

const FROM = posix.dirname(OUTPUT);

/**
 * Resolves the schema and tool modules of each server to the specifiers that the declaration file
 * imports. `paths` are the server module paths inside the project `root`.
 */
export function planServers(
	imports: readonly SubpathImport[],
	root: string,
	paths: readonly string[],
) {
	const files = paths.map(path => toPosix(relative(root, path)));

	return groupServerFiles(files).map(({ id, schema, tools }) => {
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

function toPosix(path: string) {
	return path.split(sep).join(posix.sep);
}
