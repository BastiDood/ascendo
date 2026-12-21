import { link, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { pinStagingDirectory, currentPinFile } from '#artifacts.ts';
import { parseTimestamp } from '#report.ts';
import { digestValue } from '#run/digest/index.ts';
import { ifExists, move, readJson, writeJson } from '#run/files.ts';

import { InvalidPinError, Pin } from './file.ts';

/** Runs never enumerate history or fall back to another Pin. */
export async function readPin(root: string, harness: string, known?: Snapshot) {
	const selected = await selection(root, harness, known);
	if (typeof selected !== 'undefined') return await loadSnapshot(root, harness, selected);
}

export async function selection(root: string, harness: string, known?: Snapshot) {
	const file = currentPinFile(root, harness);
	const text = await ifExists(async () => await readFile(file, 'utf8'));
	if (typeof text === 'undefined') return;

	const name = text.replace(/\r?\n$/v, '');
	if (known?.name === name) return known;

	const selected = snapshot(name);
	if (typeof selected === 'undefined') {
		throw new InvalidPinError(file, 'selection');
	}

	return selected;
}

export async function loadSnapshot(root: string, harness: string, entry: Snapshot) {
	const file = join(dirname(currentPinFile(root, harness)), entry.name);
	const pin = await readSnapshot(file);
	if (typeof pin === 'undefined') throw new InvalidPinError(file, 'missing');
	if (
		pin.run.harness === harness &&
		pin.report === entry.report &&
		pin.startedAt === entry.startedAt
	) {
		return pin;
	}

	throw new InvalidPinError(file, 'mismatch');
}

export async function snapshotNames(root: string, harness: string) {
	const directory = dirname(currentPinFile(root, harness));
	return await ifExists(async () => await readdir(directory));
}

export function* snapshotEntries(names: readonly string[] | undefined, current?: Snapshot) {
	if (typeof names === 'undefined') return;

	for (const name of names) {
		const entry = name === current?.name ? current : snapshot(name);
		if (typeof entry !== 'undefined') yield entry;
	}
}

export function snapshot(name: string) {
	if (!name.endsWith('.json')) return;

	const separator = name.lastIndexOf('-');
	const report = name.slice(separator + 1, -'.json'.length);
	if (!/^[a-f0-9]{32}$/v.test(report)) return;

	const startedAt = parseTimestamp(name.slice(0, separator));
	if (typeof startedAt === 'undefined') return;

	return { name, report, startedAt };
}

export type Snapshot = NonNullable<ReturnType<typeof snapshot>>;

/** Publish by hard link. Even an interrupted writer cannot replace a snapshot or expose a partial one. */
export async function retain(root: string, pin: Pin, { name }: Snapshot, current?: Pin) {
	const { harness } = pin.run;
	const directory = dirname(currentPinFile(root, harness));
	const file = join(directory, name);

	if (current?.report === pin.report && current.startedAt === pin.startedAt) {
		if (digestValue(current) !== digestValue(pin)) {
			throw new InvalidPinError(file, 'immutable');
		}
		return;
	}

	const staged = await stagingFile(root);
	await mkdir(directory, { recursive: true });

	try {
		await writeJson(staged, pin);

		try {
			await link(staged, file);
		} catch (error) {
			if (!Error.isError(error) || !('code' in error) || error.code !== 'EEXIST') throw error;

			const existing = await readSnapshot(file);
			if (typeof existing === 'undefined' || digestValue(existing) !== digestValue(pin)) {
				throw new InvalidPinError(file, 'immutable', { cause: error });
			}
		}
	} finally {
		await rm(staged, { force: true });
	}
}

async function readSnapshot(file: string) {
	return await readJson(file, Pin, error => {
		const problem = error instanceof SyntaxError ? 'syntax' : 'schema';
		throw new InvalidPinError(file, problem, { cause: error });
	});
}

/** The snapshot exists before the single atomic change of selection. */
export async function selectSnapshot(root: string, harness: string, { name }: Snapshot) {
	const current = currentPinFile(root, harness);
	const staged = await stagingFile(root);

	try {
		await writeFile(staged, `${name}\n`, { flag: 'wx' });
		await move(staged, current);
	} finally {
		await rm(staged, { force: true });
	}

	return join(dirname(current), name);
}

async function stagingFile(root: string) {
	const directory = pinStagingDirectory(root);
	await mkdir(directory, { recursive: true });
	return join(directory, crypto.randomUUID());
}
