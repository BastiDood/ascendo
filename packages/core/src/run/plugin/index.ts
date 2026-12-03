import { readFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';

import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';
import { toPosix } from '#posix.ts';
import { ifExists } from '#run/files.ts';
import type { PluginRoot } from '#run/history/index.ts';

import {
	AgentManifest,
	AgentMcpFile,
	AgentSchema,
	ClaudeManifest,
	ClaudeMcpFile,
	manifestServersOf,
} from './declarations.ts';
import { listPluginFiles, type PluginFiles, type Project } from './list/index.ts';

export { UnsupportedMcpError } from './declarations.ts';

/** A plugin at its root, with what it consists of there. */
interface LoadedPlugin extends PluginRoot, PluginFiles {}

/** A plugin with a Claude manifest, a Codex manifest, an Agent Plugins manifest, or several of them. */
export interface Plugin extends LoadedPlugin {
	/** The MCP servers that the plugin declares, which the suite fakes, sorted by name. */
	readonly servers: readonly string[];
}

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

/** Where the plugins are, and the project that tests them. */
export interface PluginSource extends Project {
	/** A directory with `.claude-plugin/marketplace.json`, or one plugin. */
	readonly source: string;
}

/**
 * The plugins that `.claude-plugin/marketplace.json` of `source` lists, or else `source` itself as
 * one plugin, sorted by name.
 */
export async function loadPlugins({ source, ...project }: PluginSource) {
	const marketplace = await readOptional(
		join(source, '.claude-plugin', 'marketplace.json'),
		Marketplace,
	);
	if (typeof marketplace === 'undefined') return [await loadPlugin(resolve(source), project)];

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
			const plugin = await loadPlugin(resolve(source, entry), project);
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
async function loadPlugin(root: string, project: Project) {
	const declarations = await declarationsOf(root);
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

	const listed = await listPluginFiles(root, project);
	const loaded = { name: first.name, root, ...listed } satisfies LoadedPlugin;
	const ignored = declarations.find(({ manifest }) => !isListed(loaded, manifest));
	if (typeof ignored !== 'undefined') {
		throw new PluginSourceError(
			first.name,
			`has the manifest ${ignored.manifest}, which .gitignore or .ascignore ignores. A negated pattern in .ascignore restores it.`,
		);
	}
	const servers = await Promise.all(
		declarations.map(async declaration => await serversOf(loaded, declaration)),
	);
	return {
		...loaded,
		servers: [...new Set(servers.flat())].sort(compareCodeUnits),
	} satisfies Plugin;
}

interface ManifestFile {
	readonly manifest: string;
	readonly name: string;
}

interface AgentDeclaration extends ManifestFile {
	readonly format: 'agent';
}

interface ServerDeclaration extends ManifestFile {
	readonly format: 'codex' | 'claude';
	/** The servers that the manifest declares inline. */
	readonly inline: readonly string[];
	/** The MCP files that the manifest names. */
	readonly named: readonly string[];
}

/** What one manifest declares. */
type Declaration = AgentDeclaration | ServerDeclaration;

/** The declarations of each manifest that exists, in the order of Codex: Agent Plugins, Codex, then Claude. */
async function declarationsOf(root: string) {
	const [agent, codex, claude] = await Promise.all([
		agentDeclaration(root),
		manifestDeclaration(root, 'codex'),
		manifestDeclaration(root, 'claude'),
	]);
	return [agent, codex, claude].filter(declaration => typeof declaration !== 'undefined');
}

/** A Codex manifest declares its servers as a Claude manifest does. */
async function manifestDeclaration(root: string, format: 'codex' | 'claude') {
	const manifest = join(root, `.${format}-plugin`, 'plugin.json');
	const parsed = await readOptional(manifest, ClaudeManifest);
	if (typeof parsed === 'undefined') return;

	const { name, mcpServers } = parsed;
	const { names, files } = manifestServersOf(name, mcpServers);
	return { format, manifest, name, inline: names, named: files } satisfies ServerDeclaration;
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
	return { format: 'agent', manifest, name } satisfies AgentDeclaration;
}

/** The servers of the manifest, of the MCP files that it names, and of the MCP file of its format. */
async function serversOf(plugin: LoadedPlugin, declaration: Declaration) {
	switch (declaration.format) {
		case 'agent':
			return (await readListed(plugin, 'mcp.json', AgentMcpFile)) ?? [];
		case 'codex':
		case 'claude': {
			const { inline, named } = declaration;
			const [fromFile = [], fromNamed] = await Promise.all([
				readListed(plugin, '.mcp.json', ClaudeMcpFile),
				Promise.all(named.map(async file => await readNamed(plugin, file))),
			]);
			return [...inline, ...fromNamed.flat(), ...fromFile];
		}
	}
}

/** A file that a manifest names must be there, so that a typo never hides a server. */
async function readNamed(plugin: LoadedPlugin, file: string) {
	const servers = await readListed(plugin, file, ClaudeMcpFile);
	if (typeof servers !== 'undefined') return servers;
	throw new InvalidPluginFileError(
		join(plugin.root, file),
		'The manifest names it, but the plugin has no such file, or .gitignore or .ascignore ignores it.',
	);
}

/** Absent when the file is no part of the plugin, so that an ignored file declares no server. */
async function readListed<Output>(plugin: LoadedPlugin, file: string, schema: z.ZodType<Output>) {
	const path = join(plugin.root, file);
	if (isListed(plugin, path)) return await readOptional(path, schema);
}

function isListed({ root, files }: LoadedPlugin, path: string) {
	return files.includes(toPosix(relative(root, path)));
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
