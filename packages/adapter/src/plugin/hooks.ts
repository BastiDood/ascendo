import type { HookCommand } from '@ascendo/core';
import type { Startup } from '@ascendo/core/harness';
import type { UnknownRecord } from 'type-fest';
import { z } from 'zod';

import { normalizePath } from '#paths.ts';

/** The hook file that a harness reads on its own. It matches in any letter case. */
const HOOKS = 'hooks/hooks.json';

interface HookSources {
	readonly files: ReadonlyMap<string, Uint8Array>;
	/** The manifests and the marketplace entry. */
	readonly declarations: Iterable<UnknownRecord>;
}

/** Reads the command of every hook that a file or a declaration of the plugin holds. */
export function hooksOf({ files, declarations }: HookSources) {
	return hooksIn(sourcesOf({ files, declarations }));
}

function* sourcesOf({ files, declarations }: HookSources) {
	for (const [path, bytes] of files) {
		if (path.toLowerCase() === HOOKS) yield jsonOf(bytes);
	}

	for (const { hooks } of declarations) {
		if (typeof hooks === 'undefined') continue;
		for (const source of Array.isArray(hooks) ? hooks : [hooks]) {
			yield typeof source === 'string' ? jsonOf(files.get(normalizePath(source))) : source;
		}
	}
}

/** Null for a file that is missing or no JSON. No hook file has that value. */
function jsonOf(bytes?: Uint8Array) {
	if (typeof bytes === 'undefined') return null;

	try {
		const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
		return value;
	} catch (error) {
		if (error instanceof SyntaxError) return null;
		throw error;
	}
}

/**
 * The commands of parsed hook files. A command is never interpreted. A hook that starts an agent, a
 * hook of an unknown kind, a file with modules, and a file of another shape are opaque.
 */
export function hooksIn(sources: Iterable<unknown>): Startup {
	const commands: HookCommand[] = [];
	for (const source of sources) {
		const events = eventsOf(source);
		if (events === null) return null;
		for (const { hooks } of Object.values(events).flat()) {
			for (const hook of hooks) {
				const handler = handlerOf(hook);
				if (handler === null) return null;
				if (handler.type !== 'command') continue;

				const { command, args, commandWindows, command_windows: alias } = handler;
				commands.push(typeof args === 'undefined' ? command : [command, ...args]);
				if (typeof commandWindows !== 'undefined') commands.push(commandWindows);
				if (typeof alias !== 'undefined') commands.push(alias);
			}
		}
	}
	return commands;
}

const Events = z.record(z.string(), z.array(z.looseObject({ hooks: z.array(z.unknown()) })));
const HookFile = z.union([
	z
		.looseObject({
			hooks: Events,
			/** The JavaScript of a mod, which Claude Code runs in every session. It fails the file. */
			modules: z.never().exactOptional(),
		})
		.transform(({ hooks }) => hooks),
	Events,
]);

function eventsOf(source: unknown) {
	try {
		return HookFile.parse(source);
	} catch (error) {
		if (error instanceof z.ZodError) return null;
		throw error;
	}
}

/**
 * The fields that hold a command. Each other field only changes when or how the command runs. A
 * harness can add another field that holds a command. Its command stays unnoticed until this schema
 * lists the field. Recheck the fields when the lockfile moves a harness.
 */
const Command = z.looseObject({
	type: z.literal('command'),
	command: z.string(),
	args: z.array(z.string()).exactOptional(),
	/** Codex runs it instead of `command` on Windows. It reads both spellings. */
	commandWindows: z.string().exactOptional(),
	command_windows: z.string().exactOptional(),
});

const Handler = z.discriminatedUnion('type', [
	Command,
	// A Fake Server records the handler of its tool. The other two read no file of a plugin.
	z.looseObject({ type: z.enum(['mcp_tool', 'prompt', 'http']) }),
]);

function handlerOf(hook: unknown) {
	try {
		return Handler.parse(hook);
	} catch (error) {
		if (error instanceof z.ZodError) return null;
		throw error;
	}
}
