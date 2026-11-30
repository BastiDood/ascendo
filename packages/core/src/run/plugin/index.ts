import { readdir, readFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';
import { ifExists } from '#run/files.ts';

import {
	AgentManifest,
	AgentMcpFile,
	AgentSchema,
	ClaudeManifest,
	ClaudeMcpFile,
	manifestServersOf,
} from './declarations.ts';

export { UnsupportedMcpError } from './declarations.ts';

/** A plugin with a Claude manifest, a Codex manifest, an Agent Plugins manifest, or several of them. */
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
 * What a harness loads from a plugin of any format. The MCP servers are faked, but their
 * declarations stay in the key, so that a renamed server reruns the plugin.
 */
const COMPONENTS = [
	'.claude-plugin',
	'.codex-plugin',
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
			`${root} has no .claude-plugin/plugin.json, no .codex-plugin/plugin.json, and no plugin.json with an Agent Plugins $schema, so it is no plugin that Ascendo supports.`,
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

/**
 * Each harness reads the manifest of its own format, so the plugin declares the servers of every
 * manifest that it has. Every manifest must give the plugin the same name. Without a Claude manifest,
 * Claude Code names the plugin by its directory, so the directory must have that name too.
 */
async function loadPlugin(root: string) {
	const [declarations, namespaces] = await Promise.all([
		declarationsOf(root),
		namespacesOf(root),
	]);
	const [first] = declarations;
	if (typeof first === 'undefined') throw new PluginManifestError(root);

	const other = declarations.find(({ name }) => name !== first.name);
	if (typeof other !== 'undefined') {
		throw new InvalidPluginFileError(
			other.manifest,
			`It names the plugin ${other.name}, but ${first.manifest} names it ${first.name}.`,
		);
	}
	const directory = basename(root);
	if (!declarations.some(({ format }) => format === 'claude') && directory !== first.name) {
		throw new PluginSourceError(
			first.name,
			`is in the directory ${directory}. Without .claude-plugin/plugin.json, Claude Code names a plugin by its directory.`,
		);
	}
	return pluginOf(
		first.name,
		root,
		declarations.flatMap(({ servers }) => servers),
		[...COMPONENTS, ...namespaces, ...declarations.flatMap(({ files }) => files)],
	);
}

/** What one manifest declares. */
interface Declaration {
	readonly format: 'agent' | 'codex' | 'claude';
	readonly manifest: string;
	readonly name: string;
	readonly servers: readonly string[];
	/** The configuration files that the manifest names, which change what a session does. */
	readonly files: readonly string[];
}

/** The declarations of each manifest that exists, in the order of Codex: Agent Plugins, Codex, then Claude. */
async function declarationsOf(root: string) {
	const [agent, codex, claude] = await Promise.all([
		agentDeclaration(root),
		manifestDeclaration(root, 'codex'),
		manifestDeclaration(root, 'claude'),
	]);
	return [agent, codex, claude].filter(declaration => typeof declaration !== 'undefined');
}

async function namespacesOf(root: string) {
	const entries =
		(await ifExists(async () => await readdir(root, { withFileTypes: true }))) ?? [];
	return entries.flatMap(entry =>
		entry.isDirectory() && NAMESPACE.test(entry.name) ? [entry.name] : [],
	);
}

/**
 * The servers of `.mcp.json`, and of the manifest: inline, or in the files that it names. A Codex
 * manifest declares its servers as a Claude manifest does.
 */
async function manifestDeclaration(root: string, format: 'codex' | 'claude') {
	const manifest = join(root, `.${format}-plugin`, 'plugin.json');
	const parsed = await readOptional(manifest, ClaudeManifest);
	if (typeof parsed === 'undefined') return;

	const { name, mcpServers } = parsed;
	const { names, files } = manifestServersOf(name, mcpServers);
	const [fromFile, fromFiles] = await Promise.all([
		readOptional(join(root, '.mcp.json'), ClaudeMcpFile),
		Promise.all(files.map(async file => await readNamed(join(root, file), ClaudeMcpFile))),
	]);
	const servers = [...names, ...fromFiles.flat()];
	if (typeof fromFile !== 'undefined') servers.push(...fromFile);
	return { format, manifest, name, servers, files } satisfies Declaration;
}

/** A file that a manifest names must exist, so that a typo never hides a server. */
async function readNamed<Output>(file: string, schema: z.ZodType<Output>) {
	const value = await readOptional(file, schema);
	if (typeof value === 'undefined') {
		throw new InvalidPluginFileError(file, 'The manifest names it, but it does not exist.');
	}
	return value;
}

/**
 * An Agent Plugin declares its servers only in `mcp.json`. A root `plugin.json` is its manifest only
 * when its `$schema` names Agent Plugins, as Codex reads it. Any other file of that name is no
 * manifest.
 */
async function agentDeclaration(root: string) {
	const manifest = join(root, 'plugin.json');
	const value = await readOptional(manifest, z.json());
	if (typeof value === 'undefined') return;
	const { success: isAgentPlugin } = AgentSchema.safeParse(value);
	if (!isAgentPlugin) return;

	const { name } = parseValue(manifest, value, AgentManifest);
	const servers = await readOptional(join(root, 'mcp.json'), AgentMcpFile);
	return {
		format: 'agent',
		manifest,
		name,
		servers: servers ?? [],
		files: [],
	} satisfies Declaration;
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
	return parseValue(file, value, schema);
}

function parseValue<Output>(file: string, value: unknown, schema: z.ZodType<Output>) {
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
