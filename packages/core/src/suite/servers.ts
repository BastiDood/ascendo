import { posix } from 'node:path';

import type { Writable } from 'type-fest';

import { compareCodeUnits } from '#order.ts';

import { isModule, isPublic, stemOf } from './names.ts';

export interface ToolFile {
	readonly name: string;
	readonly file: string;
}

export interface ServerFiles {
	readonly id: string;
	readonly schema?: string;
	readonly sql?: string;
	readonly resources?: string;
	readonly tools: readonly ToolFile[];
}

/**
 * The paths must be POSIX. The server ID is the name of the parent directory because `sync` passes
 * paths relative to the project root, below any suite directory.
 */
export function groupServerFiles(paths: readonly string[]) {
	return Map.groupBy(paths, file => posix.basename(posix.dirname(file)))
		.entries()
		.filter(([id]) => isPublic(id))
		.map(([id, files]) => toServer(id, files))
		.toArray()
		.sort(({ id: a }, { id: b }) => compareCodeUnits(a, b));
}

function toServer(id: string, files: readonly string[]) {
	const tools: ToolFile[] = [];
	const server: Writable<ServerFiles> = { id, tools };
	for (const file of files) {
		switch (posix.basename(file)) {
			case '+schema.sql':
				server.sql = file;
				break;
			case '+schema.ts':
				server.schema = file;
				break;
			case '+resources.ts':
				server.resources = file;
				break;
			default:
				addTool(tools, file);
		}
	}

	tools.sort(({ name: a }, { name: b }) => compareCodeUnits(a, b));
	return server;
}

function addTool(tools: ToolFile[], file: string) {
	const name = stemOf(file);
	if (file.endsWith('.ts') && isModule(name)) tools.push({ name, file });
}
