import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { ifExists } from '@ascendo/adapter/files';
import type { History, RecordedPlace, ResumableHistory } from '@ascendo/core/harness';

import { configOf, PROJECT } from '#session/index.ts';

/** Claude stores one file for the session and a tree of agent files under its ID. */
export async function readHistories(home: string, session: string, record: boolean) {
	const file = pathOf(home, session);
	const directory = join(dirname(file), session, 'subagents');
	const entries = await ifExists(
		async () => await readdir(directory, { recursive: true, withFileTypes: true }),
	);

	const histories: History[] = [];
	const text = record
		? await readFile(file, 'utf8')
		: await ifExists(async () => await readFile(file, 'utf8'));
	if (typeof text !== 'undefined') histories.push({ id: session, text });

	if (typeof entries === 'undefined') return histories;

	const children = entries.filter(
		entry => entry.isFile() && entry.name.startsWith('agent-') && entry.name.endsWith('.jsonl'),
	);
	const files = await Promise.all(
		children.map(async ({ name, parentPath }) => ({
			id: name.slice('agent-'.length, -'.jsonl'.length),
			text: await readFile(join(parentPath, name), 'utf8'),
		})),
	);

	return [...histories, ...files];
}

/** The session forks this copy, so that the recording stays the same for every session. */
export async function writeHistory(home: string, { id, text }: ResumableHistory) {
	const file = pathOf(home, id);
	await mkdir(dirname(file), { recursive: true });
	await writeFile(file, text);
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
