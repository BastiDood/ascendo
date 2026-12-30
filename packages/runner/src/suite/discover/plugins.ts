import { AscendoError } from '@ascendo/core';
import type { Harness, PluginFiles } from '@ascendo/core/harness';
import { ascending } from 'd3-array';

import { checkScope, PluginSourceError } from '#plugins/index.ts';

/** The fields of a plugin that discovery checks a suite against. */
export interface DeclaringPlugin {
	readonly name: string;
	/** The MCP servers that the plugin declares. */
	readonly servers: readonly string[];
	/** Where it has a command. Absent without one. */
	readonly command?: string;
}

export class UnknownPluginError extends AscendoError {
	override readonly name = 'UnknownPluginError';
	readonly owner: string;
	readonly plugin: string;

	constructor(owner: string, plugin: string) {
		super(
			`${owner} references plugin \`${plugin}\`. Ascendo could not find it in the plugin source.`,
		);
		this.owner = owner;
		this.plugin = plugin;
	}
}

/** The `scope` of a harness rejects a plugin, which `cause` explains. */
export class PluginRejectedError extends AscendoError {
	override readonly name = 'PluginRejectedError';
	readonly harness: string;
	readonly plugin: string;

	constructor(harness: string, cause: PluginSourceError) {
		super(`The harness \`${harness}\` cannot load plugin \`${cause.plugin}\`.`, { cause });
		this.harness = harness;
		this.plugin = cause.plugin;
	}
}

/** A run would contact the real server, which an offline evaluation must never do. */
export class MissingFakeServerError extends AscendoError {
	override readonly name = 'MissingFakeServerError';
	readonly plugin: string;
	readonly server: string;

	constructor(plugin: string, server: string) {
		super(
			`Plugin \`${plugin}\` declares the MCP server \`${server}\`. It has no fake in \`+servers/${server}/\`.`,
		);
		this.plugin = plugin;
		this.server = server;
	}
}

/** Claude Code has merged commands into skills. Codex converts some of them into skills under other names. */
export class UnsupportedCommandError extends AscendoError {
	override readonly name = 'UnsupportedCommandError';
	readonly plugin: string;
	readonly path: string;

	constructor(plugin: string, path: string) {
		super(
			`Plugin \`${plugin}\` has a command in \`${path}\`. Commands are obsolete; Claude Code has merged them into skills. Move each one to \`skills/<name>/SKILL.md\`.`,
		);
		this.plugin = plugin;
		this.path = path;
	}
}

/** The plugins that the sessions of `owner` load, sorted by name; `fallback` applies when it declares none. */
export function pluginSetOf(
	owner: string,
	fallback: readonly string[],
	known: ReadonlySet<string>,
	declared?: readonly string[],
) {
	const set = new Set(declared ?? fallback).values().toArray().sort(ascending);
	for (const plugin of set) {
		if (!known.has(plugin)) throw new UnknownPluginError(owner, plugin);
	}

	return set;
}

/**
 * Every server that a plugin under test declares has a fake of the same name, so that no session
 * contacts a real server. Every fake is a user server in every session. Plugins that declare the
 * same server thus share its fake.
 */
export function checkFakes(
	used: ReadonlySet<string>,
	fakes: ReadonlySet<string>,
	plugins: Iterable<DeclaringPlugin>,
) {
	for (const { name, servers } of plugins) {
		if (!used.has(name)) continue;

		const missing = servers.find(server => !fakes.has(server));
		if (typeof missing !== 'undefined') throw new MissingFakeServerError(name, missing);
	}
}

/** No plugin under test has a command. Another plugin of the source may keep its own. */
export function checkCommands(used: ReadonlySet<string>, plugins: Iterable<DeclaringPlugin>) {
	for (const { name, command } of plugins) {
		if (used.has(name) && typeof command !== 'undefined') {
			throw new UnsupportedCommandError(name, command);
		}
	}
}

/**
 * The checked plugin scope of a plugin by harness ID. It calls each scope before any session, so that a
 * plugin that a harness cannot load fails early. A suite without that harness never sees the rejection.
 */
export function scopesOf(plugin: PluginFiles, harnesses: readonly Pick<Harness, 'id' | 'scope'>[]) {
	return new Map(
		harnesses.values().map(harness => {
			const scope = scopeOf(harness, plugin);
			checkScope(harness.id, plugin, scope);
			return [harness.id, scope] as const;
		}),
	);
}

function scopeOf({ id, scope }: Pick<Harness, 'id' | 'scope'>, plugin: PluginFiles) {
	try {
		return scope(plugin);
	} catch (error) {
		throw error instanceof PluginSourceError ? new PluginRejectedError(id, error) : error;
	}
}
