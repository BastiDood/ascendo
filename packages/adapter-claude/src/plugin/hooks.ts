import { dictionary } from '@ascendo/adapter/dictionary';
import { normalizePath } from '@ascendo/adapter/paths';
import type { StartCommand } from '@ascendo/core/harness';
import type { UnknownRecord } from 'type-fest';
import { z } from 'zod';

import { isReported } from '#events.ts';

import { ROOTS } from './layout.ts';

/** The hook file that Claude Code reads on its own. It matches in any letter case. */
const HOOKS = 'hooks/hooks.json';

/** A manifest or the marketplace entry. */
export interface Declaration {
	/** The file of the manifest; absent for the entry. */
	readonly source?: string;
	readonly value: UnknownRecord;
}

interface HookSources {
	readonly files: ReadonlyMap<string, Uint8Array>;
	readonly declarations: Iterable<Declaration>;
}

/** Reads every hook that a file or a declaration of the plugin holds. */
export function* hooksOf({ files, declarations }: HookSources) {
	for (const [path, bytes] of files) {
		if (path.toLowerCase() === HOOKS) yield* hooksOfFile(jsonOf(bytes), path);
	}

	for (const {
		source,
		value: { hooks },
	} of declarations) {
		if (typeof hooks === 'undefined') continue;
		for (const own of Array.isArray(hooks) ? hooks : [hooks]) {
			if (typeof own === 'string') {
				const file = normalizePath(own);
				yield* hooksOfFile(jsonOf(files.get(file)), file);
			} else {
				yield* hooksOfDeclaration(own, source);
			}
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

/** Claude Code reads the events of a file only below its `hooks`. */
export function hooksOfFile(value: unknown, source: string) {
	const file = parseOrNull(HookFile, value);
	return startsOf(file === null ? null : file.hooks, source);
}

/** Claude Code reads the events of a declaration only right in its `hooks` key. */
export function hooksOfDeclaration(value: unknown, source?: string) {
	return startsOf(parseOrNull(Events, value), source);
}

/** The commands of the events. No text tells what unreadable events or a hook of an unknown kind run. */
function* startsOf(events: Events | null, source?: string) {
	const holder = typeof source === 'undefined' ? {} : { source };

	if (events === null) {
		yield { ...holder, texts: null } satisfies StartCommand;
		return;
	}

	for (const [event, groups] of events) {
		const start = isReported(event) ? { ...holder, event } : holder;
		for (const { hooks } of groups) {
			for (const hook of hooks) {
				const handler = parseOrNull(Handler, hook);
				if (handler === null) {
					yield { ...start, texts: null } satisfies StartCommand;
				} else if (handler.type === 'command') {
					const { command, args } = handler;
					const texts = [command];
					if (typeof args !== 'undefined') texts.push(...args);
					yield {
						...start,
						texts: texts.some(text => hidesRoot(text)) ? null : texts,
					} satisfies StartCommand;
				}
			}
		}
	}
}

/** Null for a value of another shape. */
function parseOrNull<Output>(schema: z.ZodType<Output>, value: unknown) {
	try {
		return schema.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) return null;
		throw error;
	}
}

/** Whether the text names the variable of the plugin root in a form that `ROOTS` misses, such as `${CLAUDE_PLUGIN_ROOT:-.}`. */
function hidesRoot(text: string) {
	return ROOTS.reduce(
		(rest, { marker }) => rest.replaceAll(marker.toLowerCase(), ''),
		text.toLowerCase(),
	).includes('claude_plugin_root');
}

type Events = z.infer<typeof Events>;
const Events = dictionary(z.array(z.looseObject({ hooks: z.array(z.unknown()) })));

const HookFile = z.looseObject({
	hooks: Events,
	/** The JavaScript of a mod, which Claude Code runs in every session. It fails the file. */
	modules: z.never().exactOptional(),
});

/**
 * The fields that hold a command. Each other field only changes when or how the command runs. A new
 * version of Claude Code can add another field that holds a command. Its command stays unnoticed until
 * this schema lists the field. Recheck the fields when the lockfile moves the harness.
 */
const Command = z.looseObject({
	type: z.literal('command'),
	command: z.string(),
	args: z.array(z.string()).exactOptional(),
});

const Handler = z.discriminatedUnion('type', [
	Command,
	// A Fake Server records the handler of its tool. The session reports each tool call of the agent of
	// an `agent` hook. The other two read no file of a plugin.
	z.looseObject({ type: z.enum(['agent', 'http', 'mcp_tool', 'prompt']) }),
]);
