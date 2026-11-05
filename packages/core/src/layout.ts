import { posix } from 'node:path';

import { isModule, isPublic, stemOf } from './names.ts';
import { compareCodeUnits } from './order.ts';

export interface ToolFile {
	readonly name: string;
	readonly file: string;
}

export interface ServerFiles {
	readonly id: string;
	schema?: string;
	search?: string;
	readonly tools: ToolFile[];
}

/** The paths must be POSIX, because the server ID is the name of the parent directory. */
export function groupServerFiles(paths: readonly string[]) {
	const groups = Map.groupBy(paths, file => posix.basename(posix.dirname(file)));

	const servers = groups
		.entries()
		.filter(([id]) => isPublic(id))
		.map(([id, files]) => {
			const grouped = files.reduce<ServerFiles>(
				(server, file) => {
					const name = posix.basename(file);
					const stem = stemOf(file);
					if (name === '+search.sql') {
						server.search = file;
					} else if (stem === '+schema') {
						server.schema = file;
					} else if (name.endsWith('.ts') && isModule(stem)) {
						server.tools.push({ name: stem, file });
					}
					return server;
				},
				{ id, tools: [] },
			);

			grouped.tools.sort(({ name: a }, { name: b }) => compareCodeUnits(a, b));
			return grouped;
		})
		.toArray();

	return servers.sort(({ id: a }, { id: b }) => compareCodeUnits(a, b));
}
