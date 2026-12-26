import type { Dirent } from 'node:fs';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
	cacheDirectory,
	evidenceDirectory,
	locksDirectory,
	logsDirectory,
	resumeDirectory,
	stagingDirectory,
} from '#artifacts.ts';
import { ifExists } from '#files/index.ts';
import { forEachInPool } from '#pool/index.ts';

export const SESSION = '+session.json';
export const SCORES = '+scores';
export const EVIDENCE = '+evidence';
/** It is beside the IDs of the sessions. */
export const REACHED = '+reached';
/** Beside the sessions of the last message of a conversation. */
export const BLOCKED = '+blocked';
const JSON_FILE = '.json';

/** Where the Store of one harness keeps each part. */
export class Directories {
	readonly cache: string;
	readonly evidence: string;
	readonly resume: string;
	readonly locks: string;
	readonly logs: string;
	readonly staging: string;

	constructor(root: string, harness: string) {
		this.cache = join(cacheDirectory(root), harness);
		this.evidence = join(evidenceDirectory(root), harness);
		this.resume = join(resumeDirectory(root), harness);
		this.locks = join(locksDirectory(root), harness);
		this.logs = join(logsDirectory(root), harness);
		this.staging = join(stagingDirectory(root), harness);
	}
}

/** The file of a value that its digest names. */
export function digestFile(directory: string, digest: string) {
	return join(directory, `${digest}${JSON_FILE}`);
}

/** The digest of each value in `directory`. */
export async function digestsIn(directory: string) {
	const digests = new Set<string>();
	for (const { name } of await entriesOf(directory)) {
		if (name.endsWith(JSON_FILE)) digests.add(name.slice(0, -JSON_FILE.length));
	}
	return digests;
}

/**
 * Only a record makes a session. Git keeps the ignored evidence of a session that another branch
 * lacks. The rest of such a directory says nothing about what the chain reached.
 */
export async function sessionsIn(directory: string) {
	const ids: string[] = [];
	const entries = await entriesOf(directory);
	await forEachInPool(directoriesOf(entries), async id => {
		if (await exists(join(directory, id, SESSION))) ids.push(id);
	});
	return ids;
}

export async function existing(paths: readonly string[]) {
	const found: string[] = [];
	await forEachInPool(paths, async path => {
		if (await exists(path)) found.push(path);
	});
	return found;
}

export async function exists(path: string) {
	const entry = await ifExists(async () => await stat(path));
	return typeof entry !== 'undefined';
}

export async function makeDirectory(path: string) {
	await mkdir(path, { recursive: true });
}

/** The entries of `directory` with their file types; none when it is missing. */
export async function entriesOf(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return entries ?? [];
}

export function directoriesOf(entries: Iterable<Dirent>) {
	const names: string[] = [];
	for (const entry of entries) if (entry.isDirectory()) names.push(entry.name);
	return names;
}
