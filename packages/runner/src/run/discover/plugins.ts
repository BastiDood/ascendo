import { compareCodeUnits } from '@ascendo/adapter/order';
import { AscendoError } from '@ascendo/core';
import type { Harness, PluginFiles } from '@ascendo/core/harness';

import { checkScope, PluginSourceError } from '#run/plugin/index.ts';

/** The fields of a plugin that discovery checks a suite against. */
export interface DeclaringPlugin {
	readonly name: string;
	/** The MCP servers that the plugin declares. */
	readonly servers: readonly string[];
}

export class UnknownPluginError extends AscendoError {
	override readonly name = 'UnknownPluginError';
	readonly owner: string;
	readonly plugin: string;

	constructor(owner: string, plugin: string) {
		super(`${owner} names plugin \`${plugin}\`. The plugin source does not provide it.`);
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

/** The plugins that the sessions of `owner` load, sorted by name; `fallback` applies when it declares none. */
export function pluginSetOf(
	owner: string,
	fallback: readonly string[],
	known: ReadonlySet<string>,
	declared?: readonly string[],
) {
	const set = new Set(declared ?? fallback).values().toArray().sort(compareCodeUnits);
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
	plugins: readonly DeclaringPlugin[],
	used: ReadonlySet<string>,
	fakes: ReadonlySet<string>,
) {
	for (const { name, servers } of plugins) {
		if (!used.has(name)) continue;

		const missing = servers.find(server => !fakes.has(server));
		if (typeof missing !== 'undefined') throw new MissingFakeServerError(name, missing);
	}
}

/**
 * The checked plugin scope of every plugin for every harness by harness ID and then by plugin name.
 * It calls each scope before any session, so that a plugin that a harness cannot load fails early.
 * A suite without that harness never sees the rejection.
 */
export function scopesOf(
	harnesses: readonly Pick<Harness, 'id' | 'scope'>[],
	plugins: readonly PluginFiles[],
) {
	return new Map(
		harnesses.values().map(harness => {
			const scopes = plugins.values().map(plugin => {
				const scope = scopeOf(harness, plugin);
				checkScope(harness.id, plugin, scope);
				return [plugin.name, scope] as const;
			});
			return [harness.id, new Map(scopes)] as const;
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
