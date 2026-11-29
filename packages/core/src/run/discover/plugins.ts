import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';

/** The fields of a plugin that discovery checks a suite against. */
export interface DeclaringPlugin {
	readonly name: string;
	/** The MCP servers that the plugin declares. */
	readonly servers: readonly string[];
}

/** A fake of the suite, which belongs to a plugin when it fakes a server that the plugin declares. */
export interface FakeServer {
	readonly id: string;
	readonly plugin?: string;
}

export class UnknownPluginError extends AscendoError {
	override readonly name = 'UnknownPluginError';
	readonly owner: string;
	readonly plugin: string;

	constructor(owner: string, plugin: string) {
		super(`${owner} names plugin ${plugin}, which the plugin source does not provide.`);
		this.owner = owner;
		this.plugin = plugin;
	}
}

/** A run would contact the real server, which an offline evaluation must never do. */
export class MissingFakeServerError extends AscendoError {
	override readonly name = 'MissingFakeServerError';
	readonly plugin: string;
	readonly server: string;

	constructor(plugin: string, server: string) {
		super(
			`Plugin ${plugin} declares the MCP server ${server}, which has no fake in plugins/${plugin}/${server}/.`,
		);
		this.plugin = plugin;
		this.server = server;
	}
}

export class UnknownFakeServerError extends AscendoError {
	override readonly name = 'UnknownFakeServerError';
	readonly server: string;

	constructor(server: string, problem: string) {
		super(`The fake ${server} ${problem}`);
		this.server = server;
	}
}

/** A session continues the session of its turn, so it loads the plugins that the turn loaded. */
export class InheritedPluginsError extends AscendoError {
	override readonly name = 'InheritedPluginsError';
	readonly owner: string;

	constructor(owner: string) {
		super(
			`${owner} continues a turn, so it loads the plugins of the turn and cannot set plugins.`,
		);
		this.owner = owner;
	}
}

/** The plugins that the sessions of `owner` load, sorted by name; `fallback` applies when it declares none. */
export function pluginSetOf(
	owner: string,
	declared: readonly string[] | undefined,
	fallback: readonly string[],
	known: ReadonlySet<string>,
) {
	const set = [...new Set(declared ?? fallback)].sort(compareCodeUnits);
	for (const plugin of set) {
		if (!known.has(plugin)) throw new UnknownPluginError(owner, plugin);
	}
	return set;
}

/**
 * Every server that a plugin under test declares has a fake, and every fake fakes a server that
 * its plugin declares, so that no session contacts a real server.
 */
export function checkFakes(
	plugins: readonly DeclaringPlugin[],
	used: ReadonlySet<string>,
	fakes: readonly FakeServer[],
) {
	const declared = new Map(
		plugins.map(({ name, servers }) => [
			name,
			new Set(servers.map(server => fakeIdOf(name, server))),
		]),
	);
	for (const { id, plugin } of fakes) {
		if (typeof plugin === 'undefined') continue;

		const servers = declared.get(plugin);
		if (typeof servers === 'undefined') {
			throw new UnknownFakeServerError(
				id,
				`names plugin ${plugin}, which the plugin source does not provide.`,
			);
		}
		if (!servers.has(id)) {
			throw new UnknownFakeServerError(
				id,
				`fakes a server that plugin ${plugin} does not declare.`,
			);
		}
	}

	const ids = new Set(fakes.map(({ id }) => id));
	for (const { name, servers } of plugins) {
		if (!used.has(name)) continue;

		const missing = servers.find(server => !ids.has(fakeIdOf(name, server)));
		if (typeof missing !== 'undefined') throw new MissingFakeServerError(name, missing);
	}
}

/** The servers of a session that loads `plugins`: the user servers, and the fakes of those plugins. */
export function serversFor<Server extends FakeServer>(
	servers: readonly Server[],
	plugins: readonly string[],
) {
	return servers.filter(({ plugin }) => isLoaded(plugin, plugins));
}

/** A user server is in every session; the fake of a plugin server only where its plugin loads. */
export function isLoaded(plugin: FakeServer['plugin'], plugins: readonly string[]) {
	return typeof plugin === 'undefined' || plugins.includes(plugin);
}

/** Claude Code names a plugin server `plugin:<plugin>:<server>`. */
function fakeIdOf(plugin: string, server: string) {
	return `plugin:${plugin}:${server}`;
}
