import { posix } from 'node:path';

import {
	isInert,
	PluginSourceError,
	splitFrontMatter,
	type Part,
	type PluginFiles,
	type PluginModel,
	type Unit,
} from '@ascendo/core/adapter';
import type { JsonObject, JsonValue } from 'type-fest';
import { z } from 'zod';

import {
	agentAttributesOf,
	attributesOf,
	frontMatterOf,
	type AgentAttributes,
	type Attributes,
} from './front.ts';
import {
	AGENTS,
	COMMANDS,
	isManifest,
	isModeled,
	MANIFEST,
	MARKDOWN,
	PRELOAD_LIMIT,
	PROCESS_PATHS,
	RELATIVE,
	ROOTS,
	SETTINGS,
	SKILL_FILE,
	SKILLS,
	SOURCE,
} from './layout.ts';
import { inlineCommands } from './shell.ts';

const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** A manifest or a marketplace entry: any JSON object. */
const Declaration = z.record(z.string(), z.json());
/** The plugin settings that the model reads. Claude Code runs `subagentStatusLine` only on a terminal. */
const Settings = z.object({ agent: z.string().optional() });

/** Without a Claude manifest and without a marketplace entry, Claude Code names a plugin by its directory. */
export class PluginDirectoryError extends PluginSourceError {
	override readonly name = 'PluginDirectoryError';
	readonly directory: string;

	constructor(plugin: string, directory: string) {
		super(
			plugin,
			`is in the directory \`${directory}\`. Without \`${MANIFEST}\`, Claude Code names a plugin by its directory.`,
		);
		this.directory = directory;
	}
}

type Problem =
	| 'invalid'
	| 'case'
	| 'extension'
	| 'duplicate'
	| 'inexact'
	| 'preload'
	| 'limit'
	| 'agent';

/** A file that Claude Code tolerates but reads otherwise than written. */
export class PluginFileError extends PluginSourceError {
	override readonly name = 'PluginFileError';
	readonly path: string;
	readonly problem: Problem;

	constructor(plugin: string, path: string, problem: Problem, options?: ErrorOptions) {
		super(plugin, `cannot load \`${path}\`: it ${problemOf(problem)}.`, options);
		this.path = path;
		this.problem = problem;
	}
}

function problemOf(problem: Problem) {
	switch (problem) {
		case 'invalid':
			return 'is invalid';
		case 'case':
			return 'is spelled in another letter case than Claude Code reads';
		case 'extension':
			return `has an extension other than \`${MARKDOWN}\``;
		case 'duplicate':
			return `holds two spellings of \`${SKILL_FILE}\``;
		case 'inexact':
			return `is no exact \`${SKILL_FILE}\``;
		case 'preload':
			return 'preloads a name that resolves to no single skill or command that the model can invoke';
		case 'limit':
			return `preloads more than ${PRELOAD_LIMIT} distinct names`;
		case 'agent':
			return 'sets an `agent` that names no single agent of the plugin';
	}
}

/** A name as its namespace and its last segment. */
interface Place {
	readonly namespace: readonly string[];
	readonly leaf: string;
}

/** A skill or a command as its front matter attributes and its body. */
export interface Document {
	readonly attributes: Attributes;
	readonly body: string;
}

/** A plugin as the model reads it. */
export interface Plugin extends Pick<PluginFiles, 'name' | 'directory' | 'entry'> {
	readonly paths: readonly string[];
	/** Each manifest that Claude Code reads by its path. */
	readonly manifests: ReadonlyMap<string, JsonObject>;
	/** `settings.json`, or no keys without one. */
	readonly settings: z.infer<typeof Settings>;
	/** Reads each Markdown file by its path. The model reads only the front matter that Claude Code reads. */
	readonly documents: ReadonlyMap<string, Reader>;
}

/** Reads a Markdown file as what Claude Code loads it as. */
export interface Reader {
	readonly prompt: () => Document;
	readonly agent: () => AgentAttributes;
}

interface Prompt extends Document {
	readonly anchor: string;
	/** Whether Claude Code loads its `hooks`. It reads them only from a `SKILL.md`. */
	readonly hooks: boolean;
	readonly place: Place;
	readonly extras: readonly Part[];
}

type Origin = 'root' | 'child' | 'command';

/** The skill directories that Claude Code loads and the origin of each `SKILL.md`. */
interface Layout {
	/** Whether Claude Code loads the root `SKILL.md`: nothing is at `skills`. */
	readonly rooted: boolean;
	readonly loaded: ReadonlySet<string>;
	readonly origins: ReadonlyMap<string, Origin>;
}

/** Reads the files of a plugin for `modelOf`. A manifest or a front matter that does not parse fails the plugin. */
export function model({ files, ...plugin }: PluginFiles) {
	const { name } = plugin;
	const settings = files.get(SETTINGS);
	return modelOf({
		...plugin,
		paths: [...files.keys()],
		manifests: new Map(
			files
				.entries()
				.filter(([path]) => isManifest(path))
				.map(
					([path, bytes]) =>
						[
							path,
							fileOf(name, path, bytes, text => Declaration.parse(JSON.parse(text))),
						] as const,
				),
		),
		settings:
			typeof settings === 'undefined'
				? {}
				: fileOf(name, SETTINGS, settings, text => Settings.parse(JSON.parse(text))),
		documents: new Map(
			files
				.entries()
				.filter(([path]) => isInert(path))
				.map(([path, bytes]) => {
					const reader = {
						prompt: () =>
							fileOf(name, path, bytes, text => {
								const { front, body } = splitFrontMatter(text);
								return { attributes: attributesOf(frontMatterOf(front)), body };
							}),
						agent: () =>
							fileOf(name, path, bytes, text => {
								const { front } = splitFrontMatter(text);
								return agentAttributesOf(frontMatterOf(front));
							}),
					} satisfies Reader;
					return [path, reader] as const;
				}),
		),
	});
}

/** How Claude Code consumes a plugin: skills, docs, commands, and agents as units, and every other file as surface. */
export function modelOf({ name, directory, entry, paths, manifests, settings, documents }: Plugin) {
	if (typeof entry === 'undefined' && !manifests.has(MANIFEST) && directory !== name) {
		throw new PluginDirectoryError(name, directory);
	}

	const declarations = [entry, ...manifests.values()].filter(
		declaration => typeof declaration !== 'undefined',
	);

	const layout = layoutOf(name, paths);
	const rootRuns = rootSkillRuns(layout, documents);
	const {
		doc = [],
		command = [],
		agent = [],
	} = Object.groupBy(documents.entries(), ([path]) => kindOf(layout, path));
	const filesBySkill = Map.groupBy(
		paths.filter(path => !documents.has(path)),
		path => ancestorsOf(path).find(parent => layout.loaded.has(parent)),
	);
	const skillPrompts = documents
		.entries()
		.flatMap(([anchor, read]) => {
			const origin = layout.origins.get(anchor);
			if (typeof origin === 'undefined') return [];
			const skillDirectory = directoryOf(anchor);
			const { attributes, body } = read.prompt();
			const prompt = {
				anchor,
				attributes,
				body,
				hooks: attributes.hooks,
				place: skillPlaceOf(name, skillDirectory, origin, attributes),
				extras: (filesBySkill.get(skillDirectory) ?? []).map(
					path => ({ path, part: 'file' }) satisfies Part,
				),
			};
			return [prompt];
		})
		.toArray();
	const commandPrompts = command.map(([anchor, read]) => {
		const { attributes, body } = read.prompt();
		const namespace = [name, ...directoryOf(anchor).split('/').slice(1)];
		const place = { namespace, leaf: posix.basename(anchor, MARKDOWN) };
		return { anchor, attributes, body, hooks: false, place, extras: [] };
	});
	const sources = [...skillPrompts, ...commandPrompts];
	const prompts = sources.map(prompt => promptOf(prompt));
	const invocable = new Set(
		sources.flatMap(({ anchor, attributes }) =>
			attributes.invocable && attributes.described ? [anchor] : [],
		),
	);
	const preloadable = prompts.filter(({ anchor }) => invocable.has(anchor));
	const agents = agent.map(([anchor, read]) => agentOf(name, anchor, read.agent(), preloadable));
	const docs = doc.map(
		([path]) =>
			({
				anchor: path,
				names: [],
				members: [{ path, part: 'body' }],
				includes: [],
				executes: false,
			}) satisfies Unit,
	);
	const units = [...prompts, ...agents, ...docs];

	const autoloaded = new Set([
		...sources.flatMap(({ anchor, attributes }) => (attributes.paths ? [anchor] : [])),
		...mainAgentOf(name, settings, agents),
	]);
	const surfaced = new Set([
		...autoloaded,
		...sources.flatMap(({ anchor, attributes }) => (attributes.described ? [] : [anchor])),
	]);
	const shared = new Set<string>();
	const seen = new Set<string>();
	for (const unitName of units.flatMap(({ names }) => names)) {
		(seen.has(unitName) ? shared : seen).add(unitName);
	}
	const declared = declarations
		.flatMap(declaration => Object.entries(declaration))
		.filter(([key]) => key !== SOURCE)
		.flatMap(([, value]) => stringsOf(value))
		.flatMap(value => (value.startsWith(RELATIVE) ? [normalized(value).toLowerCase()] : []));
	return paths.some(path => isAtOrBelowAny(PROCESS_PATHS, path)) ||
		!declarations.every(declaration => Object.keys(declaration).every(key => isModeled(key)))
		? ({ units: [], executes: true, roots: ROOTS } satisfies PluginModel)
		: ({
				units: units.map(({ anchor, names, members, includes, executes }) => ({
					anchor,
					names: names.filter(unitName => !shared.has(unitName)),
					members: members.filter(
						({ path, part }) =>
							(part !== 'body' || !surfaced.has(anchor)) &&
							!isAtOrBelowAny(declared, path),
					),
					includes,
					executes,
				})),
				executes:
					rootRuns ||
					units.some(
						({ anchor, names, executes }) =>
							executes &&
							(autoloaded.has(anchor) ||
								names.some(unitName => shared.has(unitName))),
					),
				roots: ROOTS,
			} satisfies PluginModel);
}

/** Reads untrusted bytes. Any error of `read` fails the plugin. */
function fileOf<Value>(
	plugin: string,
	path: string,
	bytes: Uint8Array,
	read: (text: string) => Value,
) {
	try {
		return read(decoder.decode(bytes));
	} catch (error) {
		throw new PluginFileError(plugin, path, 'invalid', { cause: error });
	}
}

/** Where Claude Code loads skills from. Throws for a source that Claude Code reads otherwise than written. */
function layoutOf(plugin: string, paths: readonly string[]) {
	const miscased = paths.find(path => isMiscased(path));
	if (typeof miscased !== 'undefined') throw new PluginFileError(plugin, miscased, 'case');
	const spellings = Map.groupBy(
		paths.filter(path => posix.basename(path).toLowerCase() === SKILL_FILE.toLowerCase()),
		path => directoryOf(path),
	);
	const scanned = new Map(
		spellings.entries().flatMap(([found, skillFiles]) => {
			const origin = originOf(found);
			return origin === 'none' ? [] : [[found, { origin, skillFiles }] as const];
		}),
	);
	const loaded = new Map(
		scanned
			.entries()
			.filter(([found]) => !ancestorsOf(found).some(above => scanned.has(above))),
	);
	for (const [skillDirectory, { skillFiles }] of loaded) {
		if (skillFiles.length > 1) throw new PluginFileError(plugin, skillDirectory, 'duplicate');
	}
	const rooted = !paths.some(path => path === SKILLS || path.startsWith(`${SKILLS}/`));
	const layout = {
		rooted,
		loaded: new Set(loaded.keys()),
		origins: new Map(
			loaded
				.values()
				.flatMap(({ origin, skillFiles }) =>
					skillFiles.map(path => [path, origin] as const),
				),
		),
	} satisfies Layout;
	const {
		skill = [],
		command = [],
		agent = [],
	} = Object.groupBy(paths, path => kindOf(layout, path));
	const extended = [...skill, ...command, ...agent].find(
		path => !isInert(path) && path.toLowerCase().endsWith(MARKDOWN),
	);
	if (typeof extended !== 'undefined') throw new PluginFileError(plugin, extended, 'extension');
	for (const [path, origin] of layout.origins) {
		if (origin !== 'command' && posix.basename(path) !== SKILL_FILE) {
			throw new PluginFileError(plugin, path, 'inexact');
		}
	}
	const root = spellings.get('')?.find(path => path !== SKILL_FILE);
	if (rooted && typeof root !== 'undefined') throw new PluginFileError(plugin, root, 'inexact');
	return layout;
}

/** `settings.json` or a component directory in another letter case. Only a case-insensitive file system loads it. */
function isMiscased(path: string) {
	const [head = ''] = path.split('/', 1);
	const lower = head.toLowerCase();
	if (head === lower) return false;
	switch (lower) {
		case SETTINGS:
		case SKILLS:
		case COMMANDS:
		case AGENTS:
			return true;
		default:
			return false;
	}
}

/** Whether the root `SKILL.md` that Claude Code loads runs code. */
function rootSkillRuns({ rooted }: Layout, documents: Plugin['documents']) {
	const read = documents.get(SKILL_FILE);
	if (!rooted || typeof read === 'undefined') return false;
	const { attributes, body } = read.prompt();
	const { length } = inlineCommands(body);
	return attributes.hooks || length > 0;
}

/** The agent that the `agent` setting names. Its body is in every session. */
function mainAgentOf(plugin: string, { agent }: Plugin['settings'], agents: readonly Unit[]) {
	if (typeof agent === 'undefined') return [];
	const [main, ...rest] = agents.filter(({ names }) =>
		names.some(agentName => agentName === agent || agentName.endsWith(`:${agent}`)),
	);
	if (typeof main === 'undefined' || rest.length > 0) {
		throw new PluginFileError(plugin, SETTINGS, 'agent');
	}
	return [main.anchor];
}

/** How Claude Code loads a Markdown file. */
function kindOf(layout: Layout, path: string) {
	if (layout.origins.has(path)) return 'skill';
	if (ancestorsOf(path).some(parent => layout.loaded.has(parent))) return 'doc';
	if (path.startsWith(`${COMMANDS}/`)) return 'command';
	return path.startsWith(`${AGENTS}/`) ? 'agent' : 'surface';
}

function* ancestorsOf(path: string) {
	for (let parent = directoryOf(path); parent !== ''; parent = directoryOf(parent)) yield parent;
}

/** The place of a skill directory: `skills/` by its `name`, a directory in it by its own name, both sanitized, and one below `commands/` by its path. */
function skillPlaceOf(
	plugin: string,
	skillDirectory: string,
	origin: Origin,
	{ name }: Attributes,
) {
	switch (origin) {
		case 'root': {
			const own = ownNameOf([plugin], name.trim());
			return { namespace: [plugin], leaf: sanitize(own === '' ? SKILLS : own) };
		}
		case 'child':
			return { namespace: [plugin], leaf: sanitize(posix.basename(skillDirectory)) };
		case 'command':
			return {
				namespace: [plugin, ...directoryOf(skillDirectory).split('/').slice(1)],
				leaf: posix.basename(skillDirectory),
			};
	}
}

/** Where Claude Code loads a skill directory from. */
function originOf(skillDirectory: string) {
	if (skillDirectory === SKILLS) return 'root';
	if (directoryOf(skillDirectory) === SKILLS) return 'child';
	return skillDirectory === COMMANDS || skillDirectory.startsWith(`${COMMANDS}/`)
		? 'command'
		: 'none';
}

/** Whether `path` is at or below any of the lower-case `prefixes`. It matches in any letter case. */
function isAtOrBelowAny(prefixes: readonly string[], path: string) {
	const lower = path.toLowerCase();
	return prefixes.some(
		prefix => prefix === '' || lower === prefix || lower.startsWith(`${prefix}/`),
	);
}

/** Each UTF-16 code unit outside `[a-zA-Z0-9_-]` becomes `-`. */
function sanitize(name: string) {
	let sanitized = '';
	for (let index = 0; index < name.length; ++index) {
		const unit = name.charAt(index);
		const kept =
			(unit >= 'a' && unit <= 'z') ||
			(unit >= 'A' && unit <= 'Z') ||
			(unit >= '0' && unit <= '9') ||
			'_-'.includes(unit);
		sanitized += kept ? unit : '-';
	}
	return sanitized;
}

function promptOf({ anchor, place, attributes, body, hooks, extras }: Prompt) {
	const { length } = inlineCommands(body);
	return {
		anchor,
		names: namesOf(place, attributes),
		members: [{ path: anchor, part: 'body' }, ...extras],
		includes: [],
		executes: hooks || length > 0,
	} satisfies Unit;
}

/** The name of the place and the `name` of the front matter within its namespace. */
function namesOf({ namespace, leaf }: Place, { name }: Attributes) {
	const primary = [...namespace, leaf].join(':');
	if (name === '') return [primary];
	const alias = [...namespace, ownNameOf(namespace, name)].join(':');
	return alias === primary ? [primary] : [primary, alias];
}

/** A name without the prefix of its namespace. */
function ownNameOf(namespace: readonly string[], name: string) {
	const prefix = `${namespace.join(':')}:`;
	return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

/** An agent by its `name` or its stem. A preload resolves by its name, by `<plugin>:<name>`, or by the suffix `:<name>`. The first that matches must match one unit. */
function agentOf(
	plugin: string,
	anchor: string,
	{ name, skills }: AgentAttributes,
	prompts: readonly Unit[],
) {
	const { size } = new Set(skills);
	if (size > PRELOAD_LIMIT) throw new PluginFileError(plugin, anchor, 'limit');
	const preloads = skills.flatMap(preload => {
		const [match, ...rest] =
			[preload, `${plugin}:${preload}`]
				.map(qualified => prompts.filter(({ names }) => names.includes(qualified)))
				.find(({ length }) => length > 0) ??
			prompts.filter(({ names }) => names.some(unitName => unitName.endsWith(`:${preload}`)));
		if (typeof match === 'undefined' || rest.length > 0) {
			throw new PluginFileError(plugin, anchor, 'preload');
		}
		return [match];
	});
	const leaf = name === '' ? posix.basename(anchor, MARKDOWN) : name;
	return {
		anchor,
		names: [[plugin, ...directoryOf(anchor).split('/').slice(1), leaf].join(':')],
		members: [{ path: anchor, part: 'body' }],
		includes: [...new Set(preloads.map(({ anchor: included }) => included))],
		executes: false,
	} satisfies Unit;
}

/** The parent of `path`. It is empty at the plugin root. */
function directoryOf(path: string) {
	const slash = path.lastIndexOf('/');
	return slash === -1 ? '' : path.slice(0, slash);
}

function stringsOf(value: JsonValue | undefined): string[] {
	if (typeof value === 'string') return [value];
	return typeof value === 'object' && value !== null
		? Object.values(value).flatMap(item => stringsOf(item))
		: [];
}

function normalized(path: string) {
	const normal = posix.normalize(path);
	const trimmed = normal.endsWith('/') ? normal.slice(0, -1) : normal;
	return trimmed === '.' ? '' : trimmed;
}
