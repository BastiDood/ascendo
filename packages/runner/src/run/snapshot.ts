import { hash } from 'node:crypto';
import { copyFile, constants, link, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { settleAll } from '@ascendo/adapter/settle';
import type { WorkspaceChange } from '@ascendo/core';

import type { Database } from './database.ts';
import { ifExists, listFiles } from './files.ts';

const EXTENSION = '.db';

/** The state that a session left. */
export interface WorldState {
	/** The working directory at the end of the session. */
	readonly workspace: string;
	readonly worlds: readonly {
		readonly server: { readonly id: string };
		readonly database: Database;
	}[];
}

export async function writeDatabases(directory: string, worlds: WorldState['worlds']) {
	await mkdir(directory, { recursive: true });
	await settleAll(
		worlds.map(async ({ server: { id }, database }) => {
			await writeFile(databaseOf(directory, id), database.client.serialize());
		}),
	);
}

/**
 * The databases of `from` under a second name. Nothing changes a stored database. One file on disk
 * thus serves both.
 */
export async function linkDatabases(from: string, to: string) {
	await mkdir(to, { recursive: true });
	const servers = await databasesIn(from);
	await settleAll(
		servers.values().map(async id => {
			await link(databaseOf(from, id), databaseOf(to, id));
		}),
	);
}

export interface Snapshots {
	readonly get: (id: string) => Promise<Buffer>;
}

export async function readDatabase(directory: string, server: string) {
	return await readFile(databaseOf(directory, server));
}

/** The IDs of the servers with a database. Git keeps no empty directory. */
export async function databasesIn(directory: string) {
	const files = await ifExists(async () => await readdir(directory));
	return new Set(
		files
			?.values()
			.filter(file => file.endsWith(EXTENSION))
			.map(file => file.slice(0, -EXTENSION.length)),
	);
}

function databaseOf(directory: string, server: string) {
	return join(directory, `${server}${EXTENSION}`);
}

/** Only the files that the session wrote. The start of the session has the others. */
export async function writeChanges(
	directory: string,
	workspace: string,
	changes: readonly WorkspaceChange[],
) {
	await settleAll(
		changes
			.values()
			.filter(({ status }) => status !== 'deleted')
			.map(async ({ path }) => {
				const target = join(directory, path);
				await mkdir(dirname(target), { recursive: true });
				await copyFile(join(workspace, path), target, constants.COPYFILE_FICLONE);
			}),
	);
}

/** The exact hash of each file by its POSIX path. A session compares its final files with them. */
export async function hashWorkspace(directory: string) {
	const files = await listFiles(directory);
	return new Map(
		await Promise.all(
			files.map(async file => {
				const content = await readFile(file);
				return [toPosix(relative(directory, file)), hash('sha256', content)] as const;
			}),
		),
	);
}
