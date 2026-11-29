import { cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { OpenServer } from './agent/index.ts';
import { ifExists } from './files.ts';

const WORKSPACE = 'workspace';
const DATABASES = 'databases';

/** The paths below a directory that hold its world state, for a digest that covers it. */
export const WORLD_STATE = [WORKSPACE, DATABASES];

/** The state that a session left, as an attempt and a recording both store it. */
export interface WorldState {
	/** The working directory at the end of the session. */
	readonly workspace: string;
	readonly worlds: readonly Pick<OpenServer, 'id' | 'db'>[];
}

export async function writeWorldState(directory: string, { workspace, worlds }: WorldState) {
	await mkdir(join(directory, DATABASES));
	await Promise.all([
		cp(workspace, workspaceOf(directory), { recursive: true }),
		...worlds.map(async ({ id, db }) => {
			const file = databaseOf(directory, id);
			await mkdir(dirname(file), { recursive: true });
			await writeFile(file, db.$client.serialize());
		}),
	]);
}

export async function readDatabase(directory: string, server: string) {
	return await readFile(databaseOf(directory, server));
}

/** Git keeps no empty directory, so a missing `databases/` holds no database. */
export async function hasDatabases(directory: string, servers: readonly string[]) {
	const entries = await Promise.all(
		servers.map(async id => await ifExists(async () => await stat(databaseOf(directory, id)))),
	);
	return entries.every(entry => typeof entry !== 'undefined');
}

/** Git keeps no empty directory, so a session that left no files can have no `workspace/`. */
export async function hasWorkspace(directory: string) {
	const entry = await ifExists(async () => await stat(workspaceOf(directory)));
	return typeof entry !== 'undefined';
}

export function workspaceOf(directory: string) {
	return join(directory, WORKSPACE);
}

function databaseOf(directory: string, server: string) {
	return join(directory, DATABASES, databaseFileOf(server));
}

/**
 * The fake of a plugin server, `plugin:<plugin>:<server>`, is stored as
 * `plugins/<plugin>/<server>.db`, as the suite lays it out, because a file name on Windows cannot
 * hold `:`.
 */
export function databaseFileOf(server: string) {
	const [kind, plugin, name] = server.split(':');
	return kind === 'plugin' && typeof plugin !== 'undefined' && typeof name !== 'undefined'
		? join('plugins', plugin, `${name}.db`)
		: `${server}.db`;
}
