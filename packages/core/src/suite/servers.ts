import { posix } from 'node:path';

import type { Writable } from 'type-fest';

import { compareCodeUnits } from '#order.ts';

import { isModule, isPublic, stemOf } from './names.ts';

export interface ToolFile {
	readonly name: string;
	readonly file: string;
}

export interface ServerFiles {
	/** The MCP server name: `<server>` for a user server, `plugin:<plugin>:<server>` for a fake of a plugin server. */
	readonly id: string;
	/** The plugin whose declared server this fakes; absent for a user server, which every arm has. */
	readonly plugin?: string;
	readonly schema?: string;
	readonly sql?: string;
	readonly tools: readonly ToolFile[];
}

/**
 * The paths must be POSIX. The server ID is the name of the parent directory, because `sync` passes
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

/**
 * The fakes of plugin servers, at `plugins/<plugin>/<server>/` of the suite. Claude Code names a
 * plugin server `plugin:<plugin>:<server>`, so that its tools are `mcp__plugin_<plugin>_<server>__<tool>`.
 */
export function groupPluginServerFiles(paths: readonly string[]) {
	return Map.groupBy(paths, file => posix.dirname(file))
		.entries()
		.flatMap(([directory, files]) => {
			const server = posix.basename(directory);
			const plugin = posix.basename(posix.dirname(directory));
			return isPublic(server) && isPublic(plugin)
				? [{ ...toServer(`plugin:${plugin}:${server}`, files), plugin }]
				: [];
		})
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
