import type { PluginReads } from '@ascendo/core';
import type { Excerpt, PluginFiles, PluginScope } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { markersOf, pathTrieOf, programOf } from '#run/mention/index.ts';

import { closuresOf, type Closures } from './closures.ts';
import { startupReadsOf, type StartupReads } from './startup.ts';

export { DeclaredReadsError } from './error.ts';

/** What the code of a plugin can read. */
export interface CodeReads extends Pick<StartupReads, 'events'> {
	/** By each declared program. */
	readonly closures: Closures;
	/** The programs that a shell runs by their bare names. */
	readonly programs: readonly string[];
	/** The surface holds the reads of code that can run in every session. Each reuse trusts them. */
	readonly resident: boolean;
}

/** A plugin scope with what the code of the plugin can read. */
export interface ResolvedScope extends Pick<PluginScope, 'excerpts' | 'roots' | 'installation'> {
	/** Null for an opaque plugin. Its code can read any file of any plugin in every session. */
	readonly code: CodeReads | null;
}

/**
 * Resolves the plugin scope of each harness against the declaration of the plugin. Without a
 * declaration, any code that starts without a call makes the plugin opaque.
 */
export function resolveScopes(
	{ name, files }: Pick<PluginFiles, 'name' | 'files'>,
	scopes: ReadonlyMap<string, PluginScope>,
	declared?: PluginReads,
) {
	if (typeof declared === 'undefined') {
		return new Map(scopes.entries().map(([harness, scope]) => [harness, undeclared(scope)]));
	}

	const holders = new Set<string>();
	for (const { startup } of scopes.values()) {
		for (const { source } of startup.commands) {
			if (typeof source !== 'undefined') holders.add(source);
		}
	}

	const paths = files.keys().toArray();
	const closures = closuresOf({ name, paths, holders }, declared);
	const trie = pathTrieOf(paths);
	return new Map(
		scopes.entries().map(([harness, { excerpts, roots, startup, installation }]) => {
			const { programs } = startup;
			const { calls: markers } = markersOf([{ name, trie, roots }]);
			const names = {
				markers,
				programs: programs.map(path => programOf(name, path)),
			};
			const { events, resident } = startupReadsOf(name, startup, { names, closures });
			const resolved: Writable<ResolvedScope> = {
				roots,
				excerpts: resident === null ? excerpts : withSurface(excerpts, resident),
				code: { closures, programs, events, resident: resident !== null },
			};
			if (typeof installation !== 'undefined') resolved.installation = installation;
			return [harness, resolved];
		}),
	);
}

const NO_CODE = {
	closures: new Map<string, ReadonlySet<string>>(),
	programs: [],
	events: new Map<string, ReadonlySet<string>>(),
	resident: false,
} satisfies CodeReads;

function undeclared({
	excerpts,
	roots,
	startup: { commands, programs },
	installation,
}: PluginScope) {
	const code = commands.length > 0 || programs.length > 0 ? null : NO_CODE;
	const resolved: Writable<ResolvedScope> = { excerpts, roots, code };
	if (typeof installation !== 'undefined') resolved.installation = installation;
	return resolved;
}

/** The excerpts that stay on demand. A name of a surface excerpt must still resolve. */
function withSurface(excerpts: readonly Excerpt[], surface: ReadonlySet<string>) {
	return excerpts.reduce<Excerpt[]>((kept, excerpt) => {
		const { path, activation } = excerpt;
		if (!surface.has(path)) {
			kept.push(excerpt);
		} else if (typeof activation !== 'undefined') {
			kept.push({ ...excerpt, activation: { ...activation, surface: true } });
		}
		return kept;
	}, []);
}
