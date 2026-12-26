import { join, posix, relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';

import { groupServerFiles } from '#inventory/servers.ts';

import type { ServerModules } from './render.ts';
import { toSpecifier, type SubpathImport } from './specifier.ts';

/** POSIX path of the declaration file, relative to the project root. */
export const OUTPUT = '.ascendo/+local/+types/+servers.d.ts';

const FROM = posix.dirname(OUTPUT);

/**
 * Resolves the schema and tool modules of each server to the specifiers that the declaration file
 * imports. `paths` are the server module paths relative to the Suite.
 */
export function planServers(
	root: string,
	suite: string,
	imports: readonly SubpathImport[],
	paths: readonly string[],
) {
	return groupServerFiles(paths).map(({ id, schema, tools }) => {
		const modules = tools.map(({ name, manifest }) => ({
			name,
			specifier: specifier(manifest),
		}));

		const server: ServerModules = { id, tools: modules };
		if (typeof schema !== 'undefined') {
			server.schema = specifier(schema);
		}

		return server;
	});

	function specifier(path: string) {
		const file = toPosix(relative(root, join(suite, path)));
		return toSpecifier({ imports, file, from: FROM });
	}
}
