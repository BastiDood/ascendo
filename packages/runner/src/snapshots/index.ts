import { hash } from 'node:crypto';
import { copyFile, constants, link, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, toNamespacedPath } from 'node:path';
import { DatabaseSync, type DatabaseSyncOptions } from 'node:sqlite';

import { toPosix } from '@ascendo/adapter/paths';
import { settleAll } from '@ascendo/adapter/settle';

import type { Database } from '#database/index.ts';
import { listFiles } from '#files/index.ts';
import { forEachInPool } from '#pool/index.ts';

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
	const names = await readdir(from);
	await settleAll(
		names.map(async name => {
			await link(join(from, name), join(to, name));
		}),
	);
}

export async function readDatabase(directory: string, server: string) {
	return await readFile(databaseOf(directory, server));
}

/**
 * Nothing changes a stored database. SQLite thus reads the file itself without a lock and without a
 * copy in memory. The caller closes the connection before it releases the Session.
 */
export function openStoredDatabase(
	directory: string,
	server: string,
	options?: DatabaseSyncOptions,
) {
	// A URL of Node cannot name a long Windows path or a network share for SQLite.
	const file = encodeURIComponent(toNamespacedPath(databaseOf(directory, server)));
	const client = new DatabaseSync(`file:${file}?immutable=1`, { ...options, readOnly: true });
	// A temporary table would otherwise still work.
	client.exec('PRAGMA query_only = ON');
	return client;
}

function databaseOf(directory: string, server: string) {
	return join(directory, `${server}${EXTENSION}`);
}

/** Copies the files at the relative `paths` of `from` to the same paths of `to`. */
export async function copyFiles(from: string, to: string, paths: readonly string[]) {
	await forEachInPool(paths, async path => {
		const target = join(to, path);
		await mkdir(dirname(target), { recursive: true });
		await copyFile(join(from, path), target, constants.COPYFILE_FICLONE);
	});
}

/** The exact hash of each file by its POSIX path. A session compares its final files with them. */
export async function hashWorkspace(directory: string) {
	const hashes = new Map<string, string>();
	await forEachInPool(await listFiles(directory), async file => {
		const content = await readFile(file);
		hashes.set(toPosix(relative(directory, file)), hash('sha256', content));
	});
	return hashes;
}
