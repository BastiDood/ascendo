import { chmod, constants, cp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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

export async function listFiles(directory: string) {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	return entries.reduce<string[]>((files, entry) => {
		if (entry.isFile()) files.push(join(entry.parentPath, entry.name));
		return files;
	}, []);
}

/** Every file below `directory` with those behind a link. A copy without links has the same files. */
export async function listLinkedFiles(directory: string): Promise<string[]> {
	const entries = await readdir(directory, { withFileTypes: true });
	const files = await Promise.all(
		entries.map(async entry => {
			const path = join(directory, entry.name);
			const target = entry.isSymbolicLink()
				? await ifExists(async () => await stat(path))
				: entry;
			// A link can point at nothing.
			if (typeof target === 'undefined') return [];
			if (target.isDirectory()) return await listLinkedFiles(path);
			return target.isFile() ? [path] : [];
		}),
	);
	return files.flat();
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
 * Requests copy-on-write. A file system without it makes ordinary copies. A relative link stays
 * relative. It would otherwise name the source, which goes away with its Session.
 */
export async function copyTree(from: string, to: string) {
	await cp(from, to, {
		recursive: true,
		verbatimSymlinks: true,
		mode: constants.COPYFILE_FICLONE,
	});
}

/**
 * A path that is written before it moves into place. Disposal deletes what is still there. A write
 * that fails thus leaves nothing behind.
 */
export class StagedPath {
	readonly path: string;

	constructor(path: string) {
		this.path = path;
	}

	async [Symbol.asyncDispose]() {
		await removeTree(this.path);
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
