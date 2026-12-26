import { posix } from 'node:path';

import { AscendoError } from '@ascendo/core';
import { ascending } from 'd3-array';
import type { Writable } from 'type-fest';

import { isModule, isPublic, stemOf } from './names.ts';

export const SERVER_FILES = [
	'+servers/*/*.ts',
	'+servers/*/+schema.sql',
	'+servers/*/*/+tool.ts',
	'+servers/*/*/+handler.ts',
];

export interface ToolFile {
	readonly name: string;
	readonly manifest: string;
	readonly handler: string;
}

export interface ServerFiles {
	readonly id: string;
	readonly schema?: string;
	readonly sql?: string;
	readonly resources?: string;
	readonly tools: readonly ToolFile[];
}

export class InvalidToolLayoutError extends AscendoError {
	override readonly name = 'InvalidToolLayoutError';
	readonly file: string;

	constructor(file: string, message: string) {
		super(message);
		this.file = file;
	}
}

/** Discovery and sync both pass POSIX paths relative to the suite. */
export function groupServerFiles(paths: readonly string[]) {
	return Map.groupBy(paths, file => {
		const [, id] = file.split('/');
		if (typeof id === 'undefined') throw new TypeError(`Missing server ID in \`${file}\`.`);
		return id;
	})
		.entries()
		.filter(([id]) => isPublic(id))
		.map(([id, files]) => toServer(id, files))
		.toArray()
		.sort(({ id: a }, { id: b }) => ascending(a, b));
}

function toServer(id: string, files: readonly string[]) {
	const tools: ToolFile[] = [];
	const server: Writable<ServerFiles> = { id, tools };
	const entries = new Set(files);
	const directories = new Set<string>();
	for (const file of files) {
		const directory = posix.dirname(file);
		if (directory !== `+servers/${id}`) {
			if (isPublic(posix.basename(directory))) directories.add(directory);
			continue;
		}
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
				if (file.endsWith('.ts') && isModule(stemOf(file))) {
					throw new InvalidToolLayoutError(
						file,
						`Unexpected Tool file \`${file}\`. Each Tool needs a directory with \`+tool.ts\` and \`+handler.ts\`.`,
					);
				}
		}
	}

	for (const directory of directories) {
		const manifest = `${directory}/+tool.ts`;
		const handler = `${directory}/+handler.ts`;
		for (const path of [manifest, handler]) {
			if (!entries.has(path)) {
				throw new InvalidToolLayoutError(path, `Missing Tool file \`${path}\`.`);
			}
		}
		tools.push({ name: posix.basename(directory), manifest, handler });
	}
	tools.sort(({ name: a }, { name: b }) => ascending(a, b));
	return server;
}
