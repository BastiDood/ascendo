import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { JsonValue } from 'type-fest';
import type { z } from 'zod';

/** `--force` and a fresh session both skip a read, so that the step runs again. */
export async function readUnless<Value>(skip: boolean, read: () => Promise<Value | undefined>) {
	if (skip) return;
	return await read();
}

export async function listFiles(directory: string) {
	const entries = await readdir(directory, { recursive: true, withFileTypes: true });
	return entries.flatMap(entry => (entry.isFile() ? [join(entry.parentPath, entry.name)] : []));
}

/** Absent when the file is missing, is not JSON, or fails the schema, so that the caller treats it as stale. */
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

	const { success, data } = schema.safeParse(value);
	if (success) return data;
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

export async function writeJson(file: string, value: JsonValue) {
	await writeFile(file, `${JSON.stringify(value, null, '\t')}\n`);
}

/**
 * A reader sees the old directory or the new one, never half of one, also when `fill` is
 * interrupted.
 */
export async function replaceDirectory<T>(target: string, fill: (staging: string) => Promise<T>) {
	const staging = `${target}.staging-${crypto.randomUUID()}`;
	await mkdir(staging, { recursive: true });

	try {
		const value = await fill(staging);

		await rm(target, { recursive: true, force: true });
		await rename(staging, target);

		return value;
	} finally {
		await rm(staging, { recursive: true, force: true });
	}
}
