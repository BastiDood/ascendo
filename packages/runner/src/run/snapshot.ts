import { constants, cp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';

import type { Database } from './database.ts';
import { ifExists } from './files.ts';

const WORKSPACE = 'workspace';
const DATABASES = 'databases';

/** The paths below a directory that hold its world state. A digest that covers the state uses them. */
export const WORLD_STATE = [WORKSPACE, DATABASES];

/** The state that a session left as an attempt and a recording both store it. */
export interface WorldState {
	/** The working directory at the end of the session. */
	readonly workspace: string;
	readonly worlds: readonly {
		readonly server: { readonly id: string };
		readonly database: Database;
	}[];
}

export async function writeWorldState(directory: string, { workspace, worlds }: WorldState) {
	await mkdir(join(directory, DATABASES));
	await settleAll([
		cp(workspace, workspaceOf(directory), {
			recursive: true,
			mode: constants.COPYFILE_FICLONE,
		}),
		...worlds.map(
			async ({ server: { id }, database }) =>
				await writeFile(databaseOf(directory, id), database.client.serialize()),
		),
	]);
}

export async function readDatabase(directory: string, server: string) {
	return await readFile(databaseOf(directory, server));
}

/** Git keeps no empty directory. A missing `databases/` thus holds no database. */
export async function hasDatabases(directory: string, servers: readonly string[]) {
	const files = new Set(await ifExists(async () => await readdir(join(directory, DATABASES))));
	return servers.every(id => files.has(fileOf(id)));
}

/** Git keeps no empty directory. A session that left no files can thus have no `workspace/`. */
export async function hasWorkspace(directory: string) {
	const entry = await ifExists(async () => await stat(workspaceOf(directory)));
	return typeof entry !== 'undefined';
}

export function workspaceOf(directory: string) {
	return join(directory, WORKSPACE);
}

function databaseOf(directory: string, server: string) {
	return join(directory, DATABASES, fileOf(server));
}

function fileOf(server: string) {
	return `${server}.db`;
}
