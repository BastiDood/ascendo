import { posix } from 'node:path';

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
					} else if (isTool(stem)) {
						server.tools.push({ name: stem, file });
					}
					return server;
				},
				{ id, tools: [] },
			);
			grouped.tools.sort(({ name: a }, { name: b }) => a.localeCompare(b));
			return grouped;
		})
		.toArray();

	return servers.sort(({ id: a }, { id: b }) => a.localeCompare(b));
}

function stemOf(file: string) {
	return posix.basename(file, '.ts');
}

function isTool(stem: string) {
	return isPublic(stem) && !stem.endsWith('.test') && !stem.endsWith('.d');
}

function isPublic(name: string) {
	return !name.startsWith('+') && !name.startsWith('_');
}
