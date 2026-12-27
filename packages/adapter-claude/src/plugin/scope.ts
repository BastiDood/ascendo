import { posix } from 'node:path';

import { ancestorsOf, directoryOf, isAtOrBelow, normalizePath } from '@ascendo/adapter/paths';
import {
	isInert,
	parseFrontMatter,
	parseManifest,
	parsePluginFile,
	PluginSourceError,
	splitFrontMatter,
	stringsIn,
} from '@ascendo/adapter/plugin';
import type {
	Activation,
	Excerpt,
	PluginFiles,
	PluginScope,
	StartCommand,
} from '@ascendo/core/harness';
import type { Except, UnknownRecord } from 'type-fest';
import { z } from 'zod';

import { agentAttributesOf, attributesOf, type AgentAttributes, type Attributes } from './front.ts';
import { hooksOf, type Declaration } from './hooks.ts';
import {
	AGENTS,
	COMMANDS,
	isManifest,
	LOADED_PATHS,
	LSP_FILE,
	MANIFEST,
	MARKDOWN,
	PRELOAD_LIMIT,
	PROGRAMS,
	RELATIVE,
	ROOT,
	ROOTS,
	SETTINGS,
	SKILL_FILE,
	SKILLS,
	SOURCE,
	STARTING_KEYS,
} from './layout.ts';
import { inlineCommands } from './shell.ts';

/** The plugin settings that the scope reads. Claude Code runs `subagentStatusLine` only on a terminal. */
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
	| 'case'
	| 'extension'
	| 'duplicate'
	| 'inexact'
	| 'preload'
	| 'limit'
	| 'agent'
	| 'name';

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
		case 'name':
			return 'carries a name that another file of the plugin carries for the same tool';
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

/** A plugin as the scope reads it. */
export interface Plugin extends Pick<PluginFiles, 'name' | 'directory' | 'entry'> {
	/** The code that its hooks run. */
	readonly hooks: readonly StartCommand[];
	readonly paths: readonly string[];
	/** Each manifest that Claude Code reads by its path. */
	readonly manifests: ReadonlyMap<string, UnknownRecord>;
	/** `settings.json`, or no keys without one. */
	readonly settings: z.infer<typeof Settings>;
	/** Reads each Markdown file by its path. The scope reads only the front matter that Claude Code reads. */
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
}

/** A file whose body a name invokes: a skill, a command, or an agent. Its front matter is surface. */
interface Anchor {
	readonly anchor: string;
	/** Whether its body is also surface depends on every anchor of the plugin. */
	readonly activation: Except<Activation, 'surface'>;
}

type Origin = 'root' | 'child' | 'command';

/** A skill directory that Claude Code scans. It holds the origin and the `SKILL.md` spellings of the directory. */
interface SkillScan {
	readonly origin: Origin;
	readonly skillFiles: readonly string[];
}

/** A scanned skill directory by its path. */
type ScannedSkill = [skillDirectory: string, scan: SkillScan];

/** The skill directories that Claude Code loads and the origin of each `SKILL.md`. */
interface Layout {
	/** Whether Claude Code loads the root `SKILL.md`: nothing is at `skills`. */
	readonly rooted: boolean;
	readonly loaded: ReadonlySet<string>;
	readonly origins: ReadonlyMap<string, Origin>;
}

/** Reads the files of a plugin for `scopeOf`. A manifest or a front matter that does not parse fails the plugin. */
export function scope({ files, ...plugin }: PluginFiles) {
	const { name } = plugin;
	const settings = files.get(SETTINGS);
	const manifests = new Map(
		files
			.entries()
			.filter(([path]) => isManifest(path))
			.map(([path, bytes]) => [path, parseManifest(name, path, bytes)] as const),
	);
	const { entry = {} } = plugin;
	return scopeOf({
		...plugin,
		paths: files.keys().toArray(),
		manifests,
		hooks: hooksOf({ files, declarations: declarationsOf(entry, manifests) }).toArray(),
		settings:
			typeof settings === 'undefined'
				? {}
				: parsePluginFile(name, SETTINGS, settings, text => {
						const value: unknown = JSON.parse(text);
						return Settings.parse(value);
					}),
		documents: new Map(
			files
				.entries()
				.filter(([path]) => isInert(path))
				.map(([path, bytes]) => {
					const reader = {
						prompt: () =>
							parsePluginFile(name, path, bytes, text => {
								const { yaml, body } = splitFrontMatter(text);
								return {
									attributes: attributesOf(parseFrontMatter(yaml)),
									body,
								};
							}),
						agent: () =>
							parsePluginFile(name, path, bytes, text => {
								const { yaml } = splitFrontMatter(text);
								return agentAttributesOf(parseFrontMatter(yaml));
							}),
					} satisfies Reader;
					return [path, reader] as const;
				}),
		),
	});
}

/**
 * How Claude Code consumes a plugin. The body of each skill, command, and agent is an excerpt that
 * its names invoke. Every other file is a whole excerpt that only a mention observes. Claude Code
 * loads the front matter of each of them, the bodies that it describes them by, every file of
 * `LOADED_PATHS`, and the `SKILL.md` at the root of a plugin without `skills/` into every session.
 * These are surface.
 */
export function scopeOf({
	name,
	directory,
	entry,
	paths,
	manifests,
	hooks,
	settings,
	documents,
}: Plugin) {
	if (typeof entry === 'undefined' && !manifests.has(MANIFEST) && directory !== name) {
		throw new PluginDirectoryError(name, directory);
	}

	const replaced = new Set(paths.filter(path => isReplaced(manifests.values(), path)));
	const layout = layoutOf(
		name,
		paths.filter(path => !replaced.has(path)),
	);
	const { command = [], agent = [] } = Object.groupBy(documents.entries(), ([path]) =>
		replaced.has(path) ? 'surface' : kindOf(layout, path),
	);
	const skillPrompts = documents.entries().reduce<Prompt[]>((skills, [anchor, read]) => {
		const origin = layout.origins.get(anchor);
		if (typeof origin === 'undefined') return skills;

		const { attributes, body } = read.prompt();
		skills.push({
			anchor,
			attributes,
			body,
			hooks: attributes.hooks,
			place: skillPlaceOf(name, directoryOf(anchor), origin, attributes),
		});
		return skills;
	}, []);
	const commandPrompts = command.map(([anchor, read]) => {
		const { attributes, body } = read.prompt();
		const namespace = namespaceOf(name, anchor);
		const place = { namespace, leaf: posix.basename(anchor, MARKDOWN) };
		return { anchor, attributes, body, hooks: false, place };
	});
	const sources = [...skillPrompts, ...commandPrompts];
	const prompts = sources.map(prompt => promptOf(prompt));
	const invocable = new Set<string>();
	const autoloaded = new Set<string>();
	const undescribed = new Set<string>();
	const commands = [...hooks];
	for (const { anchor, attributes, body } of sources) {
		if (attributes.paths) {
			autoloaded.add(anchor);
			const { length } = inlineCommands(body);
			if (attributes.hooks || length > 0) commands.push({ source: anchor, texts: null });
		}
		if (!attributes.described) undescribed.add(anchor);
		else if (attributes.invocable) invocable.add(anchor);
	}

	const preloadable = prompts.filter(({ anchor }) => invocable.has(anchor));
	const agents = agent.map(([anchor, read]) => agentOf(name, anchor, read.agent(), preloadable));
	const anchors = [...prompts, ...agents];
	// The `Skill` tool and the `Agent` tool look up their names apart. A skill and an agent can share one.
	const named = new Set<`${Activation['kind']}:${string}`>();
	for (const {
		anchor,
		activation: { kind, names },
	} of anchors) {
		for (const own of names) {
			const key = `${kind}:${own}` as const;
			if (named.has(key)) throw new PluginFileError(name, anchor, 'name');
			named.add(key);
		}
	}

	for (const anchor of mainAgentOf(name, settings, agents)) autoloaded.add(anchor);

	const declarations = declarationsOf(entry, manifests);
	const declared = declarations
		.values()
		.flatMap(({ value }) => Object.entries(value))
		.filter(([key]) => key !== SOURCE)
		.flatMap(([key, value]) =>
			stringsIn(value)
				.filter(text => text === ROOT || text.startsWith(RELATIVE))
				.map(text => normalizePath(text))
				// Each of these files stays on demand as it does without the key.
				.filter(path => !repeatsScan(layout, paths, { key, path })),
		)
		.map(path => path.toLowerCase())
		.toArray();
	const loaded = [...LOADED_PATHS, ...declared];
	if (layout.rooted) loaded.push(SKILL_FILE.toLowerCase());

	const surfaced = autoloaded.union(undescribed);
	const excerpts: Excerpt[] = anchors.map(({ anchor, activation }) => ({
		path: anchor,
		part: 'body',
		activation: {
			...activation,
			surface: surfaced.has(anchor) || isAtOrBelowAny(anchor, loaded),
		},
	}));

	const anchored = new Set(anchors.values().map(({ anchor }) => anchor));
	for (const path of paths) {
		if (!anchored.has(path) && !isAtOrBelowAny(path, loaded)) {
			excerpts.push({ path, part: 'file' });
		}
	}

	if (rootSkillHooks(layout, documents)) commands.push({ source: SKILL_FILE, texts: null });
	for (const path of paths) {
		if (path.toLowerCase() === LSP_FILE) commands.push({ source: path, texts: null });
	}

	for (const { value, ...holder } of declarations) {
		if (STARTING_KEYS.some(key => Object.hasOwn(value, key))) {
			commands.push({ ...holder, texts: null });
		}
	}
	return {
		excerpts,
		startup: {
			commands,
			programs: paths.filter(
				path => directoryOf(path).toLowerCase() === PROGRAMS && !isInert(path),
			),
		},
		roots: ROOTS,
	} satisfies PluginScope;
}

/** Each declaration that Claude Code reads with the file that holds it. */
function declarationsOf(
	entry: UnknownRecord | undefined,
	manifests: ReadonlyMap<string, UnknownRecord>,
) {
	const declarations: Declaration[] = manifests
		.entries()
		.map(([source, value]) => ({ source, value }))
		.toArray();
	if (typeof entry !== 'undefined') declarations.push({ value: entry });
	return declarations;
}

/**
 * Whether a manifest keeps Claude Code from loading `path` under the name of its place. A `commands` or
 * an `agents` key replaces the scan of that directory. The names below each path of the key start at
 * that path. Only the directory itself and the files and skills right in it thus keep their names.
 * The same key of a marketplace entry only adds paths.
 */
function isReplaced(manifests: Iterable<UnknownRecord>, path: string) {
	const directory = [COMMANDS, AGENTS].find(scanned => path.startsWith(`${scanned}/`));
	if (typeof directory === 'undefined') return false;

	const parent = directoryOf(path);
	const skill = posix.basename(path).toLowerCase() === SKILL_FILE.toLowerCase();
	return Iterator.from(manifests).some(({ [directory]: value }) => {
		if (typeof value === 'undefined') return false;

		const named: unknown[] = Array.isArray(value) ? value : [value];
		return !named.some(own => {
			if (typeof own !== 'string') return false;

			const source = normalizePath(own);
			const target = skill ? parent : path;
			return source === directory || (directoryOf(source) === directory && source === target);
		});
	});
}

/** A path that a manifest or the marketplace entry gives under a key. */
interface NamedPath {
	readonly key: string;
	readonly path: string;
}

/**
 * Whether a declared path only names what Claude Code loads without the key: a default directory itself
 * or one component right in it.
 */
function repeatsScan(layout: Layout, paths: readonly string[], { key, path }: NamedPath) {
	switch (key) {
		case SKILLS:
			return path === SKILLS || loadsWholeSkill(layout, paths, path);
		case COMMANDS:
			return (
				path === COMMANDS ||
				(directoryOf(path) === COMMANDS &&
					(paths.includes(path) || loadsWholeSkill(layout, paths, path)))
			);
		case AGENTS:
			return path === AGENTS || (directoryOf(path) === AGENTS && paths.includes(path));
		default:
			return false;
	}
}

/** Whether the scan loads the directory as one skill. A `SKILL.md` below it that the scan skips could load through the key. */
function loadsWholeSkill({ loaded, origins }: Layout, paths: readonly string[], directory: string) {
	return (
		loaded.has(directory) &&
		paths.every(
			path =>
				posix.basename(path).toLowerCase() !== SKILL_FILE.toLowerCase() ||
				!isAtOrBelow(directory, path) ||
				origins.has(path),
		)
	);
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
		spellings.entries().reduce<ScannedSkill[]>((scans, [found, skillFiles]) => {
			const origin = originOf(found);
			if (origin !== 'none') scans.push([found, { origin, skillFiles }]);
			return scans;
		}, []),
	);
	const loaded = new Map(
		scanned
			.entries()
			.filter(([found]) => !ancestorsOf(found).some(above => scanned.has(above))),
	);
	for (const [skillDirectory, { skillFiles }] of loaded) {
		if (skillFiles.length > 1) throw new PluginFileError(plugin, skillDirectory, 'duplicate');
	}

	const rooted = !paths.some(isAtOrBelow.bind(null, SKILLS));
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
	} = Object.groupBy(paths, kindOf.bind(null, layout));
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
	const slash = path.indexOf('/');
	const head = slash === -1 ? path : path.slice(0, slash);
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

/** Whether the root `SKILL.md` that Claude Code loads declares hooks. */
function rootSkillHooks({ rooted }: Layout, documents: Plugin['documents']) {
	const read = documents.get(SKILL_FILE);
	if (!rooted || typeof read === 'undefined') return false;

	const { attributes } = read.prompt();
	return attributes.hooks;
}

/** The agent that the `agent` setting names. Its body is in every session. */
function mainAgentOf(plugin: string, { agent }: Plugin['settings'], agents: readonly Anchor[]) {
	if (typeof agent === 'undefined') return [];

	const [main, ...rest] = agents.filter(({ activation: { names } }) =>
		names.some(own => {
			const qualified = `${plugin}:${own}`;
			return qualified === agent || qualified.endsWith(`:${agent}`);
		}),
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

/** The place of a skill directory: `skills/` by its `name`, a directory in it by its own name, both sanitized, and one below `commands/` by its path. */
function skillPlaceOf(
	plugin: string,
	skillDirectory: string,
	origin: Origin,
	{ name }: Attributes,
) {
	switch (origin) {
		case 'root': {
			const own = ownNameOf(name.trim(), plugin);
			return { namespace: [plugin], leaf: sanitize(own === '' ? SKILLS : own) };
		}
		case 'child':
			return { namespace: [plugin], leaf: sanitize(posix.basename(skillDirectory)) };
		case 'command':
			return {
				namespace: namespaceOf(plugin, skillDirectory),
				leaf: posix.basename(skillDirectory),
			};
	}
}

/** Where Claude Code loads a skill directory from. */
function originOf(skillDirectory: string) {
	if (skillDirectory === SKILLS) return 'root';
	if (directoryOf(skillDirectory) === SKILLS) return 'child';
	return isAtOrBelow(COMMANDS, skillDirectory) ? 'command' : 'none';
}

/** Whether `path` is at or below any of the lower-case `prefixes`. It matches in any letter case. */
function isAtOrBelowAny(path: string, prefixes: readonly string[]) {
	const lower = path.toLowerCase();
	return prefixes.some(prefix => isAtOrBelow(prefix, lower));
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

function promptOf({ anchor, place, attributes, hooks }: Prompt) {
	return {
		anchor,
		activation: {
			kind: 'skill',
			names: namesOf(place, attributes),
			includes: [],
			// The session reports each shell command that the body embeds.
			executes: hooks,
		},
	} satisfies Anchor;
}

/**
 * The name of the place and the `name` of the front matter within its namespace. A name of an
 * anchor omits the plugin, which leads the namespace.
 */
function namesOf({ namespace, leaf }: Place, { name }: Attributes): Activation['names'] {
	const [, ...within] = namespace;
	const primary = [...within, leaf].join(':');

	if (name === '') return [primary];

	const alias = [...within, ownNameOf(name, namespace.join(':'))].join(':');
	return alias === primary ? [primary] : [primary, alias];
}

/** A name without the prefix of its namespace. */
function ownNameOf(name: string, namespace: string) {
	const prefix = `${namespace}:`;
	return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

/** An agent by its `name` or its stem. A preload resolves by its name, by `<plugin>:<name>`, or by the suffix `:<name>`. The first that matches must match one anchor. */
function agentOf(
	plugin: string,
	anchor: string,
	{ name, skills }: AgentAttributes,
	prompts: readonly Anchor[],
) {
	const { size } = new Set(skills);
	if (size > PRELOAD_LIMIT) throw new PluginFileError(plugin, anchor, 'limit');

	const preloads = skills.map(preload => {
		const [match, ...rest] =
			[preload, `${plugin}:${preload}`]
				.values()
				.map(qualified =>
					prompts.filter(({ activation: { names } }) =>
						names.some(own => `${plugin}:${own}` === qualified),
					),
				)
				.find(({ length }) => length > 0) ??
			prompts.filter(({ activation: { names } }) =>
				names.some(own => `${plugin}:${own}`.endsWith(`:${preload}`)),
			);
		if (typeof match === 'undefined' || rest.length > 0) {
			throw new PluginFileError(plugin, anchor, 'preload');
		}
		return `body:${match.anchor}` as const;
	});
	const leaf = name === '' ? posix.basename(anchor, MARKDOWN) : name;
	const [, ...within] = namespaceOf(plugin, anchor);
	return {
		anchor,
		activation: {
			kind: 'agent',
			names: [[...within, leaf].join(':')],
			includes: new Set(preloads).values().toArray(),
			executes: false,
		},
	} satisfies Anchor;
}

/**
 * The namespace that Claude Code gives a component at `path`. It holds the plugin and then each
 * directory between the component directory and `path`. `commands/git/push.md` of `probe` has the
 * namespace `probe:git`.
 */
function namespaceOf(plugin: string, path: string) {
	return [plugin, ...directoryOf(path).split('/').slice(1)];
}
