import { constants, copyFile, mkdir, readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { ifExists } from '@ascendo/adapter/files';
import type { History, RecordedPlace, ResumableHistory } from '@ascendo/core/harness';

import { configOf, PROJECT } from '#session/index.ts';

/** Claude stores one file for the session and a tree of agent files under its ID. */
export async function listHistories(home: string, session: string) {
	const file = pathOf(home, session);
	const directory = join(dirname(file), session, 'subagents');
	const [main, entries] = await Promise.all([
		ifExists(async () => await stat(file)),
		ifExists(async () => await readdir(directory, { recursive: true, withFileTypes: true })),
	]);

	const histories: History[] = [];
	if (typeof main !== 'undefined') histories.push({ id: session, file });
	if (typeof entries === 'undefined') return histories;
	for (const entry of entries) {
		const { name, parentPath } = entry;
		if (!entry.isFile() || !name.startsWith('agent-') || !name.endsWith('.jsonl')) continue;
		histories.push({
			id: name.slice('agent-'.length, -'.jsonl'.length),
			file: join(parentPath, name),
		});
	}
	return histories;
}

/** The session forks this copy, so that the recording stays the same for every session. */
export async function writeHistory(home: string, { id, file }: ResumableHistory) {
	const copy = pathOf(home, id);
	await mkdir(dirname(copy), { recursive: true });
	await copyFile(file, copy, constants.COPYFILE_FICLONE);
}

/**
 * The recorded calls name files by absolute paths in the old workspaces. Claude reuses such a path
 * unless it learns that the files moved.
 */
export function movedWorkspace(places: readonly Pick<RecordedPlace, 'cwd'>[], cwd: string) {
	const old = places.map(({ cwd }) => `\`${cwd}\``).join(', ');
	return `The working directory moved. Earlier messages name files in ${old}. Those files are now in \`${cwd}\` at the same relative paths. The old location no longer exists. Use only paths in the current working directory.`;
}

function pathOf(home: string, session: string) {
	return join(configOf(home), 'projects', PROJECT, `${session}.jsonl`);
}
