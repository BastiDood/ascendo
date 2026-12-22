import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { ifExists } from '@ascendo/adapter/files';
import { settleAll } from '@ascendo/adapter/settle';
import gracefulFs from 'graceful-fs';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

export { ifExists } from '@ascendo/adapter/files';

/**
 * Moves `from` to the absent path `to`. On Windows, a virus scanner can still hold a file of a new
 * entry open. Windows then refuses to move its directory. The move thus tries again for up to a
 * minute while `to` stays absent. Elsewhere it moves once.
 */
export const move = promisify(gracefulFs.rename);

/** `--refresh` and a fresh session both skip a read, so that the step runs again. */
export async function readUnless<Value>(skip: boolean, read: () => Promise<Value | undefined>) {
	if (skip) return;
	return await read();
}

export async function listFiles(directory: string) {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	return entries.reduce<string[]>((files, entry) => {
		if (entry.isFile()) files.push(join(entry.parentPath, entry.name));
		return files;
	}, []);
}

/** Missing files are absent. Invalid files are stale unless the caller reports the error. */
export async function readJson<Value>(
	file: string,
	schema: z.ZodType<Value>,
	invalid?: (error: SyntaxError | z.ZodError) => never,
) {
	const text = await ifExists(async () => await readFile(file, 'utf8'));
	if (typeof text === 'undefined') return;
	return parseJson(text, schema, invalid);
}

/** An invalid entry of the Store is stale. */
export async function readStored<Value>(
	file: string,
	schema: z.ZodType<Value>,
	restore: (text: string) => string,
) {
	const text = await ifExists(async () => await readFile(file, 'utf8'));
	if (typeof text !== 'undefined') return parseJson(restore(text), schema);
}

export function parseJson<Value>(
	text: string,
	schema: z.ZodType<Value>,
	invalid?: (error: SyntaxError | z.ZodError) => never,
) {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		if (error instanceof SyntaxError) return invalid?.(error);
		throw error;
	}
	try {
		return schema.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) return invalid?.(error);
		throw error;
	}
}

export async function writeJson(file: string, value: JsonValue) {
	await writeFile(file, `${JSON.stringify(value)}\n`);
}

/**
 * Fills a new directory below `staging` and moves it to `target`. The old directory first moves
 * aside below `staging`. Neither POSIX nor Windows moves a directory onto one that holds entries. A
 * reader thus sees the old directory, the new one, or none between the two moves. It never sees
 * half of one, also when `fill` is interrupted. Windows refuses to move a directory that holds an
 * open file. The caller thus holds a lock that every reader of `target` takes. `staging` lies on
 * the volume of `target`. Each move is thus a rename.
 */
export async function replaceDirectory<T>(
	staging: string,
	target: string,
	fill: (staging: string) => Promise<T>,
) {
	const filling = join(staging, crypto.randomUUID());
	const replaced = join(staging, crypto.randomUUID());
	await mkdir(filling, { recursive: true });

	try {
		const value = await fill(filling);

		await mkdir(dirname(target), { recursive: true });
		await ifExists(async () => {
			await move(target, replaced);
		});
		await move(filling, target);

		return value;
	} finally {
		await Promise.all([removeTree(filling), removeTree(replaced)]);
	}
}

/**
 * Deletes the directory at `path`, if any. Outside Windows, an entry of a directory without write
 * permission cannot be deleted. A session can make such a directory, also by a copy from its
 * read-only plugin.
 */
export async function removeTree(path: string) {
	// A Windows Harness can still hold its SQLite files briefly after a failed Session.
	const options = {
		recursive: true,
		force: true,
		maxRetries: process.platform === 'win32' ? 3 : 0,
	};

	try {
		await rm(path, options);
	} catch (error) {
		if (!Error.isError(error) || !('code' in error) || error.code !== 'EACCES') throw error;

		await makeWritable(path);
		await rm(path, options);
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
