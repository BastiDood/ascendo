import { isUtf8 } from 'node:buffer';
import { win32 } from 'node:path';

import { ancestorsOf, directoryOf, isAtOrBelow, normalizePath } from '@ascendo/adapter/paths';
import {
	parseManifest,
	parsePluginFile,
	PluginParseError,
	PluginSourceError,
	splitFrontMatter,
	stringsIn,
} from '@ascendo/adapter/plugin';
import { AscendoError } from '@ascendo/core';
import type { Excerpt, PluginFiles, PluginScope } from '@ascendo/core/harness';
import type { UnknownRecord } from 'type-fest';
import { z } from 'zod';

import {
	AGENT_MANIFEST,
	CACHE,
	codexManifestOf,
	isManifest,
	LOADED_PATHS,
	VERSION,
} from './layout.ts';
import { InstallManifests } from './manifests.ts';
import { SKILL, skillDirectoriesOf, SkillFrontMatterError, skillOf } from './skill.ts';

/** The metadata of a skill, which Codex reads when it loads the skill into every session. */
const SKILL_METADATA = 'agents/openai.yaml';

/** The skill root without a `skills` path. It is also the skill root of every Agent Plugin. */
const SKILLS = 'skills';

/** A `skills` value that Codex ignores. `path` is the ignored path of a list. */
interface SkillsProblem extends ErrorOptions {
	/** Absent when the value is no path and no list of paths. */
	readonly path?: string;
}

class SkillsPathError extends AscendoError {
	override readonly name = 'SkillsPathError';
	readonly path: string | undefined;

	constructor({ path, ...options }: SkillsProblem) {
		const rule =
			'`skills` is no path or list of paths below the plugin root that Codex reads. Each path starts with `./`, has no `/`, backslash, or drive letter right after it, and has no `..` segment';
		super(typeof path === 'undefined' ? `${rule}.` : `${rule}: \`${path}\`.`, options);
		this.path = path;
	}
}

/** A `skills` path of the plugin root itself, such as `./.`, which Codex reads but Ascendo does not scope. */
export class UnsupportedSkillRootError extends AscendoError {
	override readonly name = 'UnsupportedSkillRootError';
	readonly plugin: string;
	readonly path: string;

	constructor(plugin: string, path: string) {
		super(
			`Plugin \`${plugin}\` has the skills path \`${path}\`, which is the plugin root. Ascendo does not support the plugin root as a skill root.`,
		);
		this.plugin = plugin;
		this.path = path;
	}
}

/**
 * Where every session reaches the install of a plugin. The marker starts below `CODEX_HOME` so that it
 * also matches a call that spells the install through `$CODEX_HOME` or relative to it.
 */
const MARKER = `${CACHE.join('/')}/`;

/** Two skills of a plugin with one name, which therefore names neither of them alone. */
export class SkillNameError extends PluginSourceError {
	override readonly name = 'SkillNameError';
	readonly skill: string;
	readonly anchors: readonly [string, string];

	constructor(plugin: string, skill: string, anchors: readonly [string, string]) {
		const [first, second] = anchors;
		super(plugin, `gives the name \`${skill}\` to both \`${first}\` and \`${second}\`.`);
		this.skill = skill;
		this.anchors = anchors;
	}
}

/** A plugin with each of its manifests parsed. */
export interface CodexPlugin extends PluginFiles {
	/** Each manifest by its path. Each one is also a file of the plugin. */
	readonly manifests: ReadonlyMap<string, UnknownRecord>;
}

/** The scope of the plugin. A manifest that does not parse as an object fails the plugin. */
export function scope(plugin: PluginFiles) {
	const manifests = new Map(
		plugin.files
			.entries()
			.filter(([path]) => isManifest(path))
			.map(([path, bytes]) => [path, parseManifest(plugin.name, path, bytes)] as const),
	);
	return {
		...scopeOf({ ...plugin, manifests }),
		installation: new InstallManifests(plugin.name, manifests, plugin.entry),
	};
}

/**
 * How Codex consumes a plugin. Each directory of a `SKILL.md` below a skill root is a skill. A nested
 * `SKILL.md` starts its own. Any other `SKILL.md` is a plain file. Codex has no plugin agents. The
 * body of each skill is an excerpt that its name invokes. Every other file is a whole excerpt that
 * only a mention observes. Codex loads the front matter of each skill, its metadata, and every file
 * of `LOADED_PATHS` or a declaration into every session. These are surface.
 */
export function scopeOf({ name, files, manifests, entry }: CodexPlugin) {
	const declarations =
		typeof entry === 'undefined'
			? manifests.values().toArray()
			: [...manifests.values(), entry];
	const declared = declarations
		.values()
		.flatMap(declaration => declaredPathsOf(declaration))
		.toArray();
	const findsSkillIn = skillFinderOf(name, manifests, entry);
	const directories = new Set(
		skillDirectoriesOf(files.keys()).filter(directory => findsSkillIn(directory)),
	);
	const excerpts = files
		.entries()
		.flatMap<Excerpt>(([path, content]) =>
			excerptsOf(name, path, content, {
				skill: ancestorsOf(path).find(directory => directories.has(directory)),
				surface:
					isManifest(path) ||
					LOADED_PATHS.some(loaded => isAtOrBelow(loaded, path.toLowerCase())) ||
					declared.some(other => isAtOrBelow(other, path)),
			}),
		)
		.toArray();

	const anchors = new Map<string, string>();
	for (const { path, activation } of excerpts) {
		const names = activation?.names;
		if (typeof names === 'undefined') continue;
		for (const skill of names) {
			const other = anchors.get(skill);
			if (typeof other !== 'undefined') {
				throw new SkillNameError(name, skill, [other, path]);
			}
			anchors.set(skill, path);
		}
	}

	return {
		excerpts,
		// Ascendo cannot run the hooks of a plugin on Codex yet. Codex puts no program of a plugin on the `PATH`.
		startup: { commands: [], programs: [] },
		roots: [{ marker: MARKER, path: `${name}/${VERSION}/` }],
	} satisfies PluginScope;
}

/**
 * Whether Codex finds a skill in a directory. `plugin_skill_roots` of Codex and its walk
 * decide it. The skill roots are the `skills` paths of the manifest that Codex reads, else `skills`.
 * Without a manifest, the install writes the entry as the manifest. An Agent Plugin always has
 * `skills`. Codex finds its skills only in the direct children of a root. A `skills` value that Codex
 * ignores fails the plugin.
 */
function skillFinderOf(
	plugin: string,
	manifests: ReadonlyMap<string, UnknownRecord>,
	entry: UnknownRecord | undefined,
) {
	const read = codexManifestOf(manifests);
	if (read?.path === AGENT_MANIFEST) {
		return (directory: string) =>
			isFoundBelow(SKILLS, directory) && directoryOf(directory) === SKILLS;
	}

	try {
		const manifest = read?.manifest ?? entry;
		const declared = skillPathsOf(plugin, manifest?.skills);
		const roots = declared.length > 0 ? declared : [SKILLS];
		return (directory: string) => roots.some(root => isFoundBelow(root, directory));
	} catch (error) {
		if (error instanceof SkillsPathError) {
			throw typeof read === 'undefined'
				? new PluginSourceError(
						plugin,
						'has an entry in `.claude-plugin/marketplace.json` whose `skills` Codex ignores.',
						{ cause: error },
					)
				: new PluginParseError(plugin, read.path, { cause: error });
		}
		throw error;
	}
}

type Skills = z.infer<typeof Skills>;
/** `skills` of a manifest or of a marketplace entry. */
const Skills = z.union([z.string(), z.array(z.string())]).nullish();

/**
 * The skill roots that a `skills` value names. Throws for a value that Codex ignores on any host. Codex
 * on Windows also splits at `\` and ignores a path that starts with a drive letter.
 */
function skillPathsOf(plugin: string, value: unknown) {
	return parseSkills(value).map(path => {
		const relative = path.startsWith('./') ? path.slice(2).replaceAll('\\', '/') : '';
		const { root } = win32.parse(relative);
		if (relative === '' || root !== '' || relative.split('/').includes('..')) {
			throw new SkillsPathError({ path });
		}

		const normal = normalizePath(relative);
		if (normal === '') throw new UnsupportedSkillRootError(plugin, path);
		return normal;
	});
}

function parseSkills(value: unknown) {
	let skills: Skills;
	try {
		skills = Skills.parse(value);
	} catch (error) {
		throw new SkillsPathError({ cause: error });
	}
	return typeof skills === 'string' ? [skills] : (skills ?? []);
}

/**
 * Every path below the plugin root that a declaration names outside its skills and its source without
 * `./`. Codex takes such a path only with `./`, except `extensions["com.openai"].onboardingSkill`. The
 * scope takes every text below `extensions` with or without `./`.
 */
function* declaredPathsOf(declaration: UnknownRecord) {
	for (const [key, value] of Object.entries(declaration)) {
		if (isOnDemand(key)) continue;
		for (const text of stringsIn(value)) yield* pluginPathOf(text, key === 'extensions');
	}
}

/** Whether the paths of the declaration `key` enter the context only on demand, or place the plugin itself. Codex ignores `agents`. */
function isOnDemand(key: string) {
	switch (key) {
		case 'agents':
		case 'skills':
		case 'source':
			return true;
		default:
			return false;
	}
}

/** The POSIX path below the plugin root that `declared` names; none for a text that names no such path. */
function pluginPathOf(declared: string, acceptsBare: boolean) {
	const slashed = declared.replaceAll('\\', '/');
	if (!acceptsBare && !slashed.startsWith('./')) return [];

	const path = normalizePath(`./${slashed}`);
	return isOutside(path) ? [] : [path];
}

function isOutside(path: string) {
	switch (path) {
		case '':
		case '..':
			return true;
		default:
			return path.startsWith('../');
	}
}

/** Whether `directory` is at or below `root` without a hidden directory below `root`, which Codex skips. */
function isFoundBelow(root: string, directory: string) {
	if (!isAtOrBelow(root, directory)) return false;

	const below = directory.slice(root.length + 1);
	return !below.split('/').some(segment => segment.startsWith('.'));
}

/** Where a file lies. `skill` is the directory of the skill that Codex finds for it. `surface` says whether Codex loads it into every session. */
interface Placement {
	readonly skill: string | undefined;
	readonly surface: boolean;
}

/**
 * The excerpts of one file. The `SKILL.md` of a skill is its body, which the name of the skill
 * invokes. The metadata of a skill, a manifest, and a file that a declaration names are surface. Any
 * other file is whole.
 */
function* excerptsOf(
	plugin: string,
	path: string,
	content: Uint8Array,
	{ skill, surface }: Placement,
) {
	if (typeof skill === 'string' && path === `${skill}/${SKILL}`) {
		const { name, end, text } = parsePluginFile(plugin, path, content, decoded => {
			if (!isUtf8(content)) throw new SkillFrontMatterError('encoding');
			return { ...skillOf(decoded, skill), text: decoded };
		});
		// Codex lists a skill by its front matter in every session. Only a body that holds none of it
		// enters the context on demand. The shared splitter splits the file as Claude Code does. That split can end
		// the front matter before Codex does at `end`, such as at a `---` inside a value. Such a
		// `SKILL.md` stays surface as a whole.
		const { front } = splitFrontMatter(text);
		yield {
			path,
			part: 'body',
			activation: {
				kind: 'skill',
				names: [name],
				includes: [],
				executes: false,
				surface: surface || front.length < end,
			},
		} satisfies Excerpt;
		return;
	}

	// Codex probes the metadata of a skill in every letter case.
	const metadata =
		typeof skill === 'string' && path.slice(skill.length + 1).toLowerCase() === SKILL_METADATA;
	if (surface || metadata) return;

	yield { path, part: 'file' } satisfies Excerpt;
}
