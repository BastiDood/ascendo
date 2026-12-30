import { isInert } from '@ascendo/adapter/plugin';
import type { StartCommand, Startup } from '@ascendo/core/harness';

import { mentionsInCall, type CallNames } from '#mentions/index.ts';

import type { Closures } from './closures.ts';
import { DeclaredReadsError } from './error.ts';

/** What the code that starts without a call can read. */
export interface StartupReads {
	/** By the hook event that the harness reports. */
	readonly events: ReadonlyMap<string, ReadonlySet<string>>;
	/** The reads of code without an event, which can run in every session. Null without such code. */
	readonly resident: ReadonlySet<string> | null;
}

/** A file that a command reads. */
interface Reader {
	readonly file: string;
	/** Why the file needs an entry; absent for a text, which runs nothing. */
	readonly need?: string;
}

/**
 * Resolves the startup of a plugin against its declaration. Each program needs an entry. So does the
 * file that holds a command which names the plugin root without a file. Such an entry covers every
 * command of that file. The error lists every missing entry.
 */
export function startupReadsOf(
	plugin: string,
	{ commands, programs }: Startup,
	{ names, closures }: DeclaredCode,
) {
	const missing = new Map<string, string>();
	for (const program of programs) {
		if (!closures.has(program)) missing.set(program, 'The shell can run this program by name.');
	}

	const events = new Map<string, Set<string>>();
	let resident: Set<string> | null = null;
	for (const command of commands) {
		const { event } = command;
		let reached: Set<string>;
		if (typeof event === 'undefined') {
			resident ??= new Set<string>();
			reached = resident;
		} else {
			reached = events.getOrInsertComputed(event, () => new Set<string>());
		}
		for (const { file, need } of readersOf(plugin, command, { names, closures })) {
			const closure = closures.get(file);
			if (typeof closure !== 'undefined') for (const path of closure) reached.add(path);
			else if (typeof need === 'undefined') reached.add(file);
			else missing.getOrInsert(file, need);
		}
	}

	if (missing.size === 0) return { events, resident } satisfies StartupReads;

	const lines = missing.entries().map(([file, need]) => `\n- \`${file}\`: ${need}`);
	throw new DeclaredReadsError(
		plugin,
		`Add an entry for each file below. List the other plugin files its code can access. Use \`[]\` if it needs none.${lines.toArray().join('')}`,
	);
}

interface DeclaredCode {
	/** What a command of the plugin can name. */
	readonly names: CallNames;
	readonly closures: Closures;
}

/** The files that a command names and the file that holds it when that file must or does have an entry. */
function* readersOf(
	plugin: string,
	{ source, texts }: StartCommand,
	{ names, closures }: DeclaredCode,
) {
	let hidden = texts === null;
	for (const { mention } of mentionsInCall(texts ?? [], names)) {
		if (mention.type !== 'named') {
			hidden = true;
			continue;
		}
		for (const file of mention.files) {
			const reader: Reader = isInert(file)
				? { file }
				: { file, need: 'A command that runs automatically references this file.' };
			yield reader;
		}
	}

	if (typeof source === 'undefined') {
		if (!hidden) return;
		throw new DeclaredReadsError(
			plugin,
			'The marketplace entry runs code that Ascendo cannot trace to a plugin file. Move the code into a plugin file or remove this plugin from `dangerouslyDeclaredReads`.',
		);
	}

	if (!hidden && !closures.has(source)) return;
	yield {
		file: source,
		need:
			texts === null
				? 'Ascendo cannot determine which files this code can access.'
				: `Ascendo cannot determine which files the command \`${texts.join(' ')}\` can access.`,
	} satisfies Reader;
}
