import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';
import { ifExists } from '#run/files.ts';

import {
	AgentManifest,
	AgentMcpFile,
	ClaudeManifest,
	ClaudeMcpFile,
	manifestServersOf,
} from './declarations.ts';

export { UnsupportedMcpError } from './declarations.ts';

/** A plugin of a Claude manifest or of an Agent Plugins manifest. */
export interface Plugin {
	readonly name: string;
	/** The absolute directory of the plugin. */
	readonly root: string;
	/** The MCP servers that the plugin declares, which the suite fakes, sorted by name. */
	readonly servers: readonly string[];
	/** The paths below `root` that change what a session does, for the session key. */
	readonly components: readonly string[];
}

/**
 * What Claude Code loads from a plugin of either format. The MCP servers are faked, but their
 * declarations stay in the key, so that a renamed server reruns the plugin.
 */
const COMPONENTS = [
	'.claude-plugin',
	'.mcp.json',
	'agents',
	'commands',
	'hooks',
	'mcp.json',
	'output-styles',
	'plugin.json',
	'settings.json',
	'skills',
];

/** A top-level directory named for a reverse-domain namespace holds the client files of an Agent Plugin. */
const NAMESPACE = /^[a-z0-9\-]+(?:\.[a-z0-9\-]+)+$/v;

/** Only a plugin inside the checkout can run offline; a remote source would be fetched. */
const Marketplace = z.looseObject({
	plugins: z.array(
		z.looseObject({ name: z.string(), source: z.union([z.string(), z.looseObject({})]) }),
	),
});

export class PluginManifestError extends AscendoError {
	override readonly name = 'PluginManifestError';
	readonly root: string;

	constructor(root: string) {
		super(
			`${root} has neither .claude-plugin/plugin.json nor plugin.json, so it is no plugin that Ascendo supports.`,
		);
		this.root = root;
	}
}

export class InvalidPluginFileError extends AscendoError {
	override readonly name = 'InvalidPluginFileError';
	readonly file: string;

	constructor(file: string, problem: string, options?: ErrorOptions) {
		super(`${file} is invalid: ${problem}`, options);
		this.file = file;
	}
}

export class PluginSourceError extends AscendoError {
	override readonly name = 'PluginSourceError';
	readonly plugin: string;

	constructor(plugin: string, problem: string) {
		super(`Plugin ${plugin} ${problem}`);
		this.plugin = plugin;
	}
}

/**
 * The plugins that `.claude-plugin/marketplace.json` of `source` lists, or else `source` itself as
 * one plugin, sorted by name.
 */
export async function loadPlugins(source: string) {
	const marketplace = await readOptional(
		join(source, '.claude-plugin', 'marketplace.json'),
		Marketplace,
	);
	if (typeof marketplace === 'undefined') return [await loadPlugin(resolve(source))];

	const names = marketplace.plugins.map(({ name }) => name);
	const repeated = names.find((name, index) => names.indexOf(name) !== index);
	if (typeof repeated !== 'undefined') {
		throw new PluginSourceError(repeated, 'is listed twice in the marketplace.');
	}

	const plugins = await Promise.all(
		marketplace.plugins.map(async ({ name, source: entry }) => {
			if (typeof entry !== 'string') {
				throw new PluginSourceError(
					name,
					'has a remote source, which an offline run cannot fetch.',
				);
			}
			const plugin = await loadPlugin(resolve(source, entry));
			if (plugin.name !== name) {
				throw new PluginSourceError(name, `is named ${plugin.name} in its manifest.`);
			}
			return plugin;
		}),
	);
	return plugins.toSorted(({ name: a }, { name: b }) => compareCodeUnits(a, b));
}

/** A Claude manifest wins, as it does in Claude Code. */
async function loadPlugin(root: string) {
	const [claude, agent, namespaces] = await Promise.all([
		readOptional(join(root, '.claude-plugin', 'plugin.json'), ClaudeManifest),
		readOptional(join(root, 'plugin.json'), AgentManifest),
		namespacesOf(root),
	]);
	const components = [...COMPONENTS, ...namespaces];

	if (typeof claude !== 'undefined') return await claudePlugin(root, claude, components);
	if (typeof agent !== 'undefined') return await agentPlugin(root, agent.name, components);
	throw new PluginManifestError(root);
}

async function namespacesOf(root: string) {
	const entries =
		(await ifExists(async () => await readdir(root, { withFileTypes: true }))) ?? [];
	return entries.flatMap(entry =>
		entry.isDirectory() && NAMESPACE.test(entry.name) ? [entry.name] : [],
	);
}

/** The servers of `.mcp.json`, and of the manifest: inline, or in the files that it names. */
async function claudePlugin(
	root: string,
	{ name, mcpServers }: z.infer<typeof ClaudeManifest>,
	components: readonly string[],
) {
	const { names, files } = manifestServersOf(name, mcpServers);
	const [fromFile, fromFiles] = await Promise.all([
		readOptional(join(root, '.mcp.json'), ClaudeMcpFile),
		Promise.all(files.map(async file => await readNamed(join(root, file), ClaudeMcpFile))),
	]);
	const servers = [...names, ...fromFiles.flat()];
	if (typeof fromFile !== 'undefined') servers.push(...fromFile);
	return pluginOf(name, root, servers, [...components, ...files]);
}

/** A file that a manifest names must exist, so that a typo never hides a server. */
async function readNamed<Output>(file: string, schema: z.ZodType<Output>) {
	const value = await readOptional(file, schema);
	if (typeof value === 'undefined') {
		throw new InvalidPluginFileError(file, 'The manifest names it, but it does not exist.');
	}
	return value;
}

/** An Agent Plugin declares its servers only in `mcp.json`. */
async function agentPlugin(root: string, name: string, components: readonly string[]) {
	const servers = await readOptional(join(root, 'mcp.json'), AgentMcpFile);
	return pluginOf(name, root, servers ?? [], components);
}

/** Absent when the file is missing; a file that exists must parse, so that a typo never hides a server. */
async function readOptional<Output>(file: string, schema: z.ZodType<Output>) {
	const text = await ifExists(async () => await readFile(file, 'utf8'));
	return typeof text === 'undefined' ? text : parseText(file, text, schema);
}

function parseText<Output>(file: string, text: string, schema: z.ZodType<Output>) {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		throw error instanceof SyntaxError
			? new InvalidPluginFileError(file, `${error.message}.`)
			: error;
	}

	const { success, data, error } = schema.safeParse(value);
	if (success) return data;
	throw new InvalidPluginFileError(file, 'It does not match the expected format.', {
		cause: error,
	});
}

function pluginOf(
	name: string,
	root: string,
	servers: readonly string[],
	components: readonly string[],
) {
	return {
		name,
		root,
		servers: [...new Set(servers)].sort(compareCodeUnits),
		components,
	} satisfies Plugin;
}
