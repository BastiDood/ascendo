import { readFile, stat } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

import type { Except, JsonValue } from 'type-fest';
import { z } from 'zod';

import type { Listing, LoadedPlugin, PluginScope } from '#adapter/harness.ts';
import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';
import { toPosix } from '#posix.ts';
import { ifExists } from '#run/files.ts';

import type { PluginCopy } from './copy/index.ts';
import {
	AgentManifest,
	AgentMcpFile,
	ClaudeManifest,
	ClaudeMcpFile,
	isAgentManifest,
	manifestServersOf,
} from './declarations.ts';
import type { LoadedSource } from './layout.ts';
import { listPluginFiles, type Project } from './list/index.ts';
import { directoryOfEntry, Marketplace } from './marketplace.ts';
import type { DeclaredReads } from './reads.ts';
import { fullDigest, pluginDigests, type PluginDigests } from './scope.ts';
import { parsePluginFile, PluginSourceError } from './source.ts';

export { copyPlugins, type PluginCopy } from './copy/index.ts';
export { isAgentManifest, UnsupportedMcpError } from './declarations.ts';
export { parseFrontMatter, splitFrontMatter } from './front.ts';
export { layOutPlugin, type LoadedSource } from './layout.ts';
export { checkScope, isInert, surfaceDigests, type PluginDigests } from './scope.ts';
export { declaredReadsOf, DeclaredReadsError, type DeclaredReads } from './reads.ts';
export {
	parseManifest,
	parsePluginFile,
	PluginParseError,
	PluginSourceError,
	stringsIn,
} from './source.ts';

const MARKETPLACE_FILE = '.claude-plugin/marketplace.json';

/** The root manifest, which is an Agent Plugins manifest only with an Agent Plugins `$schema`. */
const AGENT_FILE = 'plugin.json';

/** The manifest of Codex, which Codex also reads beside an Agent Plugins manifest for its hooks and apps. */
const CODEX_FILE = '.codex-plugin/plugin.json';

/** The manifests that declare servers as a Claude manifest does in the order of Codex. */
const SERVER_FILES = [
	['codex', CODEX_FILE],
	['claude', '.claude-plugin/plugin.json'],
] as const;

/** A copy of a plugin with its plugin scope for one harness. Its digests are under that plugin scope. It keeps no bytes. */
export interface ScopedCopy extends Except<PluginCopy, 'contents'> {
	readonly scope: PluginScope;
	readonly digests: PluginDigests;
}

/**
 * The copy under the scope of each harness by harness ID. It hashes the snapshot of the copy once,
 * so that no key hashes the files again. The scoped copies leave the bytes behind.
 */
export function scopeCopy(
	{ contents, ...copy }: PluginCopy,
	scopes: Iterable<readonly [string, PluginScope]>,
	reads: DeclaredReads,
) {
	const full = fullDigest(contents);
	return new Map(
		Iterator.from(scopes).map(([harness, scope]) => {
			const digests = pluginDigests({ ...contents, scope }, full, reads);
			return [harness, { ...copy, scope, digests } satisfies ScopedCopy] as const;
		}),
	);
}

/** A plugin with a marketplace entry, a Claude manifest, a Codex manifest, an Agent Plugins manifest, or several of them. */
export interface Plugin extends LoadedPlugin {
	/** The MCP servers that the plugin declares, which the suite fakes, sorted by name. */
	readonly servers: readonly string[];
}

export class PluginManifestError extends AscendoError {
	override readonly name = 'PluginManifestError';
	readonly root: string;

	constructor(root: string) {
		super(
			`${root} has no .claude-plugin/plugin.json, no .codex-plugin/plugin.json, and no plugin.json with an Agent Plugins $schema. It is no plugin that Ascendo supports.`,
		);
		this.root = root;
	}
}

/** A manifest or a marketplace that does not parse or match its format. Also a manifest that names the plugin otherwise than another manifest or its marketplace entry. */
export class InvalidPluginFileError extends AscendoError {
	override readonly name = 'InvalidPluginFileError';
	readonly file: string;

	constructor(file: string, problem: string, options?: ErrorOptions) {
		super(`${file} is invalid: ${problem}`, options);
		this.file = file;
	}
}

/** Where the plugins are and the project that tests them. */
export interface PluginSource extends Project {
	/** A directory with `.claude-plugin/marketplace.json`, or one plugin. */
	readonly source: string;
}

/**
 * The plugins that `.claude-plugin/marketplace.json` of `source` lists, or else `source` itself as
 * one plugin, sorted by name.
 */
export async function loadPlugins({ source, ...project }: PluginSource) {
	const root = resolve(source);
	const marketplace = await readOptional(join(root, MARKETPLACE_FILE), Marketplace);
	if (typeof marketplace === 'undefined') {
		const plugin = await loadPlugin(root, project);
		return { root: dirname(root), files: [], plugins: [plugin] } satisfies LoadedSource;
	}

	const { plugins: entries } = marketplace;
	const names = entries.map(({ name }) => name);
	const repeated = names.find((name, index) => names.indexOf(name) !== index);
	if (typeof repeated !== 'undefined') {
		throw new PluginSourceError(repeated, 'is listed twice in the marketplace.');
	}

	const plugins = await Promise.all(
		entries.map(async entry => {
			const directory = directoryOfEntry(root, marketplace, entry);
			if (typeof (await ifExists(async () => await stat(directory))) === 'undefined') {
				throw new PluginSourceError(entry.name, `is not at ${directory}.`);
			}

			return await loadPlugin(directory, project, {
				marketplace: marketplace.name,
				root,
				entry,
			});
		}),
	);
	return {
		root,
		files: [MARKETPLACE_FILE],
		plugins: plugins.toSorted(({ name: a }, { name: b }) => compareCodeUnits(a, b)),
	} satisfies LoadedSource;
}

/**
 * Each harness reads the manifest of its own format and the marketplace entry. The plugin therefore declares
 * the servers of each one. Each one must give the plugin the same name.
 */
async function loadPlugin(root: string, project: Project, listing?: Listing) {
	const read = await readManifests(root);
	const manifests = declarationsOf(root, read);
	// The entry that lists a plugin declares servers as a Claude manifest does.
	const declarations =
		typeof listing === 'undefined'
			? manifests
			: [
					serverDeclaration(
						'claude',
						join(listing.root, MARKETPLACE_FILE),
						listing.entry,
					),
					...manifests,
				];
	const [first] = declarations;
	if (typeof first === 'undefined') throw new PluginManifestError(root);

	const other = declarations.find(({ name }) => name !== first.name);
	if (typeof other !== 'undefined') {
		throw new InvalidPluginFileError(
			other.manifest,
			`It names the plugin ${other.name}. ${first.manifest} names it ${first.name}.`,
		);
	}

	const listed = await listPluginFiles(root, project);
	const loaded = { name: first.name, root, ...listed } satisfies LoadedPlugin;
	const paths = manifests.map(({ manifest }) => manifest);
	if (read.has(CODEX_FILE)) paths.push(join(root, CODEX_FILE));

	const ignored = paths.find(path => !isListed(loaded, path));
	if (typeof ignored !== 'undefined') {
		throw new PluginSourceError(
			first.name,
			`has the manifest ${ignored}, which .gitignore or .ascignore ignores. A negated pattern in .ascignore restores it.`,
		);
	}

	// Claude Code reads `.mcp.json` of every plugin. Codex reads it when its manifest names no servers.
	const [fromMcpFile = [], servers] = await Promise.all([
		readListed(loaded, '.mcp.json', ClaudeMcpFile),
		Promise.all(declarations.map(async declaration => await serversOf(loaded, declaration))),
	]);
	const plugin = {
		...loaded,
		servers: [...new Set([...servers.flat(), ...fromMcpFile])].sort(compareCodeUnits),
	} satisfies Plugin;
	return typeof listing === 'undefined' ? plugin : ({ ...plugin, listing } satisfies Plugin);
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

/** A manifest that exists by its path below the root of its plugin. */
type ManifestEntry = readonly [file: string, value: JsonValue];

/** Each manifest that exists as JSON by its path below `root`. A manifest that is no JSON fails the run. */
async function readManifests(root: string) {
	const read = await Promise.all(
		[AGENT_FILE, ...SERVER_FILES.map(([, file]) => file)].map(
			async file => [file, await readOptional(join(root, file), z.json())] as const,
		),
	);
	return new Map(
		read.reduce<ManifestEntry[]>((found, [file, value]) => {
			if (typeof value !== 'undefined') found.push([file, value]);
			return found;
		}, []),
	);
}

/**
 * The declarations of the manifests of the plugin at `root` in the order of Codex: Agent Plugins,
 * Codex, then Claude. `manifests` holds each manifest by its path below `root`. Beside an Agent Plugins
 * manifest, Codex reads no name and no server of its own manifest.
 */
export function declarationsOf(root: string, manifests: ReadonlyMap<string, JsonValue>) {
	const agent = agentDeclaration(root, manifests.get(AGENT_FILE));
	const servers = SERVER_FILES.filter(
		([format]) => typeof agent === 'undefined' || format !== 'codex',
	).reduce<ServerDeclaration[]>((declared, [format, file]) => {
		const value = manifests.get(file);
		if (typeof value !== 'undefined') {
			declared.push(serverDeclaration(format, join(root, file), value));
		}
		return declared;
	}, []);
	return typeof agent === 'undefined' ? servers : [agent, ...servers];
}

function serverDeclaration(format: 'codex' | 'claude', manifest: string, value: JsonValue) {
	const { name, mcpServers } = parseValue(manifest, value, ClaudeManifest);
	const { names, files } = manifestServersOf(name, mcpServers);
	return { format, manifest, name, inline: names, named: files } satisfies ServerDeclaration;
}

/**
 * An Agent Plugin declares its servers only in `mcp.json`. A root `plugin.json` is its manifest only
 * when its `$schema` names Agent Plugins as Codex reads it. Any other file of that name is no
 * manifest.
 */
function agentDeclaration(root: string, value: JsonValue | undefined) {
	if (typeof value === 'undefined' || !isAgentManifest(value)) return;

	const manifest = join(root, AGENT_FILE);
	const { name } = parseValue(manifest, value, AgentManifest);
	return { format: 'agent', manifest, name } satisfies AgentDeclaration;
}

/** The servers of the manifest and of the MCP files that it names. An Agent Plugin names `mcp.json`. */
async function serversOf(plugin: LoadedPlugin, declaration: Declaration) {
	switch (declaration.format) {
		case 'agent':
			return (await readListed(plugin, 'mcp.json', AgentMcpFile)) ?? [];
		case 'codex':
		case 'claude': {
			const { inline, named } = declaration;
			const fromNamed = await Promise.all(
				named.map(async file => await readNamed(plugin, file)),
			);
			return [...inline, ...fromNamed.flat()];
		}
	}
}

/** A file that a manifest names must be there so that a typo never hides a server. */
async function readNamed(plugin: LoadedPlugin, file: string) {
	const servers = await readListed(plugin, file, ClaudeMcpFile);
	if (typeof servers !== 'undefined') return servers;
	throw new PluginSourceError(
		plugin.name,
		`has a manifest that names \`${file}\`. The plugin has no such file, or .gitignore or .ascignore ignores it.`,
	);
}

/**
 * Absent when the file is no part of the plugin or is missing. An ignored file therefore declares no
 * server. A file that does not parse names the plugin.
 */
async function readListed<Output>(plugin: LoadedPlugin, file: string, schema: z.ZodType<Output>) {
	const path = join(plugin.root, file);
	if (!isListed(plugin, path)) return;

	const bytes = await ifExists(async () => await readFile(path));
	if (typeof bytes === 'undefined') return;
	return parsePluginFile(plugin.name, file, bytes, text => schema.parse(JSON.parse(text)));
}

function isListed({ root, files }: LoadedPlugin, path: string) {
	return files.includes(toPosix(relative(root, path)));
}

/** Absent when the file is missing; a file that exists must parse so that a typo never hides a server. */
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
			? new InvalidPluginFileError(file, `${error.message}.`, { cause: error })
			: error;
	}
	return parseValue(file, value, schema);
}

function parseValue<Output>(file: string, value: unknown, schema: z.ZodType<Output>) {
	try {
		return schema.parse(value);
	} catch (error) {
		throw error instanceof z.ZodError
			? new InvalidPluginFileError(file, 'It does not match the expected format.', {
					cause: error,
				})
			: error;
	}
}
