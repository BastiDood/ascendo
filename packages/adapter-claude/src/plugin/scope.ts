import { posix } from 'node:path';

import {
	ancestorsOf,
	directoryOf,
	isAtOrBelow,
	isInert,
	normalizePath,
	parseFrontMatter,
	parseManifest,
	parsePluginFile,
	PluginSourceError,
	splitFrontMatter,
	stringsIn,
	type Part,
	type PluginFiles,
	type PluginScope,
	type Unit,
	type UnitKind,
} from '@ascendo/core/adapter';
import type { JsonObject } from 'type-fest';
import { z } from 'zod';

import { agentAttributesOf, attributesOf, type AgentAttributes, type Attributes } from './front.ts';
import {
	AGENTS,
	COMMANDS,
	isManifest,
	isScoped,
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

type Problem = 'case' | 'extension' | 'duplicate' | 'inexact' | 'preload' | 'limit' | 'agent';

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
	readonly paths: readonly string[];
	/** Each manifest that Claude Code reads by its path. */
	readonly manifests: ReadonlyMap<string, JsonObject>;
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
	readonly extras: readonly Part[];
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
	return scopeOf({
		...plugin,
		paths: [...files.keys()],
		manifests: new Map(
			files
				.entries()
				.filter(([path]) => isManifest(path))
				.map(([path, bytes]) => [path, parseManifest(name, path, bytes)] as const),
		),
		settings:
			typeof settings === 'undefined'
				? {}
				: parsePluginFile(name, SETTINGS, settings, text =>
						Settings.parse(JSON.parse(text)),
					),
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

/** How Claude Code consumes a plugin. Skills, docs, commands, and agents are units. Every other file is surface. */
export function scopeOf({ name, directory, entry, paths, manifests, settings, documents }: Plugin) {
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
	const skillPrompts = documents.entries().reduce<Prompt[]>((skills, [anchor, read]) => {
		const origin = layout.origins.get(anchor);
		if (typeof origin === 'undefined') return skills;
		const skillDirectory = directoryOf(anchor);
		const { attributes, body } = read.prompt();
		skills.push({
			anchor,
			attributes,
			body,
			hooks: attributes.hooks,
			place: skillPlaceOf(name, skillDirectory, origin, attributes),
			extras: (filesBySkill.get(skillDirectory) ?? []).map(
				path => ({ path, part: 'file' }) satisfies Part,
			),
		});
		return skills;
	}, []);
	const commandPrompts = command.map(([anchor, read]) => {
		const { attributes, body } = read.prompt();
		const namespace = namespaceOf(name, anchor);
		const place = { namespace, leaf: posix.basename(anchor, MARKDOWN) };
		return { anchor, attributes, body, hooks: false, place, extras: [] };
	});
	const sources = [...skillPrompts, ...commandPrompts];
	const prompts = sources.map(prompt => promptOf(prompt));
	const invocable = new Set(
		sources.reduce<string[]>((anchors, { anchor, attributes }) => {
			if (attributes.invocable && attributes.described) anchors.push(anchor);
			return anchors;
		}, []),
	);
	const preloadable = prompts.filter(({ anchor }) => invocable.has(anchor));
	const agents = agent.map(([anchor, read]) => agentOf(name, anchor, read.agent(), preloadable));
	const docs = doc.map(
		([path]) =>
			({
				anchor: path,
				kind: 'doc',
				names: [],
				members: [{ path, part: 'body' }],
				includes: [],
				executes: false,
			}) satisfies Unit,
	);
	const units = [...prompts, ...agents, ...docs];

	const autoloaded = new Set([
		...sources.reduce<string[]>((anchors, { anchor, attributes }) => {
			if (attributes.paths) anchors.push(anchor);
			return anchors;
		}, []),
		...mainAgentOf(name, settings, agents),
	]);
	const surfaced = new Set([
		...autoloaded,
		...sources.reduce<string[]>((anchors, { anchor, attributes }) => {
			if (!attributes.described) anchors.push(anchor);
			return anchors;
		}, []),
	]);
	const shared = sharedNames(units);
	const declared = declarations
		.values()
		.flatMap(declaration => Object.entries(declaration))
		.filter(([key]) => key !== SOURCE)
		.flatMap(([, value]) => stringsIn(value))
		.filter(value => value.startsWith(RELATIVE))
		.map(value => normalizePath(value).toLowerCase())
		.toArray();
	return paths.some(path => isAtOrBelowAny(PROCESS_PATHS, path)) ||
		!declarations.every(declaration => Object.keys(declaration).every(key => isScoped(key)))
		? ({ units: [], executes: true, roots: ROOTS } satisfies PluginScope)
		: ({
				units: units.map(({ anchor, kind, names, members, includes, executes }) => ({
					anchor,
					kind,
					names: names.filter(unitName => !shared[kind].has(unitName)),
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
						({ anchor, kind, names, executes }) =>
							executes &&
							(autoloaded.has(anchor) ||
								names.some(unitName => shared[kind].has(unitName))),
					),
				roots: ROOTS,
			} satisfies PluginScope);
}

/**
 * The names that two units of one kind share by kind. Claude Code loads one of them. A skill and an
 * agent can carry one name. The `Skill` tool and the `Agent` tool look up their names apart.
 */
function sharedNames(units: readonly Unit[]) {
	const seen = {
		skill: new Set<string>(),
		agent: new Set<string>(),
		doc: new Set<string>(),
	} satisfies Record<UnitKind, Set<string>>;
	const shared = {
		skill: new Set<string>(),
		agent: new Set<string>(),
		doc: new Set<string>(),
	} satisfies Record<UnitKind, Set<string>>;
	for (const { kind, names } of units) {
		for (const unitName of names) {
			(seen[kind].has(unitName) ? shared[kind] : seen[kind]).add(unitName);
		}
	}
	return shared;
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
	const rooted = !paths.some(path => isAtOrBelow(SKILLS, path));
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
			const own = ownNameOf([plugin], name.trim());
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
function isAtOrBelowAny(prefixes: readonly string[], path: string) {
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

function promptOf({ anchor, place, attributes, body, hooks, extras }: Prompt) {
	const { length } = inlineCommands(body);
	return {
		anchor,
		kind: 'skill',
		names: namesOf(place, attributes),
		members: [{ path: anchor, part: 'body' }, ...extras],
		includes: [],
		executes: hooks || length > 0,
	} satisfies Unit;
}

/**
 * The name of the place and the `name` of the front matter within its namespace. A name of a unit
 * omits the plugin, which leads the namespace.
 */
function namesOf({ namespace, leaf }: Place, { name }: Attributes) {
	const [, ...within] = namespace;
	const primary = [...within, leaf].join(':');
	if (name === '') return [primary];
	const alias = [...within, ownNameOf(namespace, name)].join(':');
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
				.values()
				.map(qualified =>
					prompts.filter(({ names }) =>
						names.some(own => `${plugin}:${own}` === qualified),
					),
				)
				.find(({ length }) => length > 0) ??
			prompts.filter(({ names }) =>
				names.some(own => `${plugin}:${own}`.endsWith(`:${preload}`)),
			);
		if (typeof match === 'undefined' || rest.length > 0) {
			throw new PluginFileError(plugin, anchor, 'preload');
		}
		return [match];
	});
	const leaf = name === '' ? posix.basename(anchor, MARKDOWN) : name;
	const [, ...within] = namespaceOf(plugin, anchor);
	return {
		anchor,
		kind: 'agent',
		names: [[...within, leaf].join(':')],
		members: [{ path: anchor, part: 'body' }],
		includes: [...new Set(preloads.map(({ anchor: included }) => included))],
		executes: false,
	} satisfies Unit;
}

/**
 * The namespace that Claude Code gives a component at `path`. It holds the plugin and then each
 * directory between the component directory and `path`. `commands/git/push.md` of `probe` has the
 * namespace `probe:git`.
 */
function namespaceOf(plugin: string, path: string) {
	return [plugin, ...directoryOf(path).split('/').slice(1)];
}
