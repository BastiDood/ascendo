import { posix } from 'node:path';

import { isModule, isPublic, stemOf } from './names.ts';
import { compareCodeUnits } from './order.ts';

export interface ToolFile {
	readonly name: string;
	readonly file: string;
}

export interface ServerFiles {
	readonly id: string;
	/** Path of `+schema.ts`; absent when the server has no state. */
	schema?: string;
	readonly tools: ToolFile[];
}

/** Groups `evals/servers/<server>/<file>.ts` paths (POSIX, relative to the project root) by server. */
export function groupServerFiles(paths: readonly string[]) {
	const groups = Map.groupBy(paths, file => posix.basename(posix.dirname(file)));

	const servers = groups
		.entries()
		.filter(([id]) => isPublic(id))
		.map(([id, files]) => {
			const grouped = files.reduce<ServerFiles>(
				(server, file) => {
					const stem = stemOf(file);
					if (stem === '+schema') {
						server.schema = file;
					} else if (isModule(stem)) {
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
