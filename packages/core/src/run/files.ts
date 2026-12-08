import { chmod, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import { settleAll } from './settle.ts';

/** `--force` and a fresh session both skip a read, so that the step runs again. */
export async function readUnless<Value>(skip: boolean, read: () => Promise<Value | undefined>) {
	if (skip) return;
	return await read();
}

export async function listFiles(directory: string) {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	return entries.flatMap(entry => (entry.isFile() ? [join(entry.parentPath, entry.name)] : []));
}

/**
 * Absent when the file is missing, is not JSON, or fails the schema, so that the caller treats it
 * as stale.
 */
export async function readJson<Value>(file: string, schema: z.ZodType<Value>) {
	const text = await ifExists(async () => await readFile(file, 'utf8'));
	if (typeof text === 'undefined') return;

	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		if (error instanceof SyntaxError) return;
		throw error;
	}

	try {
		return schema.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) return;
		throw error;
	}
}

export async function writeJson(file: string, value: JsonValue) {
	await writeFile(file, `${JSON.stringify(value, null, '\t')}\n`);
}

/**
 * Fills a new directory below `staging` and moves it to `target`. A reader sees the old directory
 * or the new one, never half of one, also when `fill` is interrupted. `staging` lies on the volume
 * of `target`, so that the move is a rename.
 */
export async function replaceDirectory<T>(
	staging: string,
	target: string,
	fill: (staging: string) => Promise<T>,
) {
	const filling = join(staging, crypto.randomUUID());
	await mkdir(filling, { recursive: true });

	try {
		const value = await fill(filling);

		await removeTree(target);
		await mkdir(dirname(target), { recursive: true });
		await rename(filling, target);

		return value;
	} finally {
		await removeTree(filling);
	}
}

/**
 * Deletes the directory at `path`, if any. Outside Windows, an entry of a directory without write
 * permission cannot be deleted. A session can make such a directory, also by a copy from its
 * read-only plugin.
 */
export async function removeTree(path: string) {
	try {
		await rm(path, { recursive: true, force: true });
	} catch (error) {
		if (!Error.isError(error) || !('code' in error) || error.code !== 'EACCES') throw error;

		await makeWritable(path);
		await rm(path, { recursive: true, force: true });
	}
}

async function makeWritable(directory: string): Promise<void> {
	// The deletion that failed can still delete other entries.
	const entries = await ifExists(async () => {
		await chmod(directory, 0o700);
		return await readdir(directory, { withFileTypes: true });
	});
	if (typeof entries === 'undefined') return;

	const directories = entries.filter(entry => entry.isDirectory());
	await settleAll(
		directories.map(async ({ name }) => {
			await makeWritable(join(directory, name));
		}),
	);
}

/** Absent when the file is missing, so that a missing file is an expected outcome and not a failure. */
export async function ifExists<Value>(read: () => Promise<Value>) {
	try {
		return await read();
	} catch (error) {
		// A call that takes the error would count as recording it before the rethrow.
		if (
			typeof error === 'object' &&
			error !== null &&
			'code' in error &&
			error.code === 'ENOENT'
		) {
			return;
		}
		throw error;
	}
}
