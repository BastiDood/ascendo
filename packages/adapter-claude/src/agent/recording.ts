import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { ifExists } from '@ascendo/adapter/files';
import { locationsOf, restore } from '@ascendo/adapter/recording';
import type { History, PluginRoot, Spell } from '@ascendo/core/harness';

import { configOf, PROJECT } from '#session/index.ts';

/** The directories of a session that its session file names. */
interface SessionPlace {
	readonly invocation: string;
	readonly home: string;
	readonly cwd: string;
	readonly plugins: readonly PluginRoot[];
	readonly spell: Spell;
}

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

/**
 * Writes the recording into the home of the session under a new session ID, so that every run that
 * continues the recording forks its own session. Returns that ID.
 */
export async function restoreRecording(
	recording: string,
	{ invocation, home, cwd, plugins, spell }: SessionPlace,
) {
	const session = crypto.randomUUID();
	const file = pathOf(home, session);
	await mkdir(dirname(file), { recursive: true });
	await writeFile(
		file,
		restore(recording, locationsOf({ invocation, cwd, home, session }, plugins, spell)),
	);

	return session;
}

function pathOf(home: string, session: string) {
	return join(configOf(home), 'projects', PROJECT, `${session}.jsonl`);
}
