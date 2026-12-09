import { isUtf8 } from 'node:buffer';
import { win32 } from 'node:path';

import {
	AscendoError,
	ancestorsOf,
	directoryOf,
	isAtOrBelow,
	isInert,
	normalizePath,
	parseManifest,
	parsePluginFile,
	PluginParseError,
	PluginSourceError,
	splitFrontMatter,
	stringsIn,
	type Part,
	type PluginFiles,
	type PluginScope,
	type Unit,
} from '@ascendo/core/adapter';
import type { JsonObject, JsonValue } from 'type-fest';

import { AGENT_MANIFEST, CACHE, codexManifestOf, isManifest, VERSION } from './layout.ts';
import { SKILL, skillDirectoriesOf, SkillFrontMatterError, skillOf } from './skill.ts';

/** The metadata of a skill, which Codex reads when it loads the skill into every session. */
const SKILL_METADATA = 'agents/openai.yaml';

/** The hooks of a plugin, which Codex runs in every session. */
const HOOKS = 'hooks/hooks.json';

/** The skill root without a `skills` path. It is also the skill root of every Agent Plugin. */
const SKILLS = 'skills';

/** A `skills` value that Codex ignores. `path` is the ignored path of a list. */
class SkillsPathError extends AscendoError {
	override readonly name = 'SkillsPathError';
	readonly path: string | undefined;

	constructor(path?: string) {
		const rule =
			'`skills` is no path or list of paths below the plugin root that Codex reads. Each path starts with `./`, has no `/`, backslash, or drive letter right after it, and has no `..` segment';
		super(typeof path === 'undefined' ? `${rule}.` : `${rule}: \`${path}\`.`);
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
			`Plugin ${plugin} has the skills path \`${path}\`, which is the plugin root. Ascendo does not support the plugin root as a skill root.`,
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
		super(
			plugin,
			`gives the name \`${skill}\` to both \`${anchors[0]}\` and \`${anchors[1]}\`.`,
		);
		this.skill = skill;
		this.anchors = anchors;
	}
}

/** A plugin with each of its manifests parsed. */
export interface CodexPlugin extends PluginFiles {
	/** Each manifest by its path. Each one is also a file of the plugin. */
	readonly manifests: ReadonlyMap<string, JsonObject>;
}

/** The scope of the plugin. A manifest that does not parse as an object fails the plugin. */
export function scope(plugin: PluginFiles) {
	const manifests = new Map(
		plugin.files
			.entries()
			.filter(([path]) => isManifest(path))
			.map(([path, bytes]) => [path, parseManifest(plugin.name, path, bytes)] as const),
	);
	return scopeOf({ ...plugin, manifests });
}

/**
 * How Codex consumes a plugin. Each directory of a `SKILL.md` below a skill root is a skill. A nested
 * `SKILL.md` starts its own. Any other `SKILL.md` is a plain file. Codex has no plugin agents. Every
 * other file is therefore surface.
 */
export function scopeOf({ name, files, manifests, entry }: CodexPlugin) {
	const declarations =
		typeof entry === 'undefined' ? [...manifests.values()] : [...manifests.values(), entry];
	const declared = declarations
		.values()
		.flatMap(declaration => declaredPathsOf(declaration))
		.toArray();
	const units = skillUnitsOf(
		name,
		files,
		skillFinderOf(name, manifests, entry),
		path => isManifest(path) || declared.some(other => isAtOrBelow(other, path)),
	).toArray();

	const anchors = new Map<string, string>();
	for (const { anchor, names } of units) {
		for (const skill of names) {
			const other = anchors.get(skill);
			if (typeof other !== 'undefined') {
				throw new SkillNameError(name, skill, [other, anchor]);
			}
			anchors.set(skill, anchor);
		}
	}

	return {
		units,
		executes:
			files.has(HOOKS) ||
			declarations.some(declaration => Object.hasOwn(declaration, 'hooks')),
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
	manifests: ReadonlyMap<string, JsonObject>,
	entry: JsonObject | undefined,
) {
	const read = codexManifestOf(manifests);
	if (read?.path === AGENT_MANIFEST) {
		return (directory: string) =>
			isFoundBelow(SKILLS, directory) && directoryOf(directory) === SKILLS;
	}

	try {
		const declared = skillPathsOf(plugin, (read?.manifest ?? entry)?.skills);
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

/**
 * The skill roots that a `skills` value names. Throws for a value that Codex ignores on any host. Codex
 * on Windows also splits at `\` and ignores a path that starts with a drive letter.
 */
function skillPathsOf(plugin: string, value: JsonValue | undefined) {
	const paths = typeof value === 'string' ? [value] : (value ?? []);
	if (!Array.isArray(paths) || !paths.every(path => typeof path === 'string')) {
		throw new SkillsPathError();
	}
	return paths.map(path => {
		const relative = path.startsWith('./') ? path.slice(2).replaceAll('\\', '/') : '';
		const { root } = win32.parse(relative);
		if (relative === '' || root !== '' || relative.split('/').includes('..')) {
			throw new SkillsPathError(path);
		}
		const normal = normalizePath(relative);
		if (normal === '') throw new UnsupportedSkillRootError(plugin, path);
		return normal;
	});
}

/**
 * Every path below the plugin root that a declaration names outside its skills and its source without
 * `./`. Codex takes such a path only with `./`, except `extensions["com.openai"].onboardingSkill`. The
 * scope takes every text below `extensions` with or without `./`.
 */
function* declaredPathsOf(declaration: JsonObject) {
	for (const [key, value] of Object.entries(declaration)) {
		if (isOnDemand(key)) continue;
		for (const text of stringsIn(value)) yield* pluginPathOf(text, key === 'extensions');
	}
}

/** Whether the paths of the declaration `key` enter the context only on demand, or place the plugin itself. */
function isOnDemand(key: string) {
	switch (key) {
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

/** The `skill` unit and the `doc` units of each skill directory that Codex finds below a skill root. */
function* skillUnitsOf(
	plugin: string,
	files: ReadonlyMap<string, Uint8Array>,
	findsSkillIn: (directory: string) => boolean,
	isSurface: (path: string) => boolean,
) {
	const directories = new Set(
		skillDirectoriesOf(files.keys()).filter(directory => findsSkillIn(directory)),
	);
	const owned = Map.groupBy(files, ([path]) =>
		ancestorsOf(path).find(directory => directories.has(directory)),
	);
	for (const [directory, entries] of owned) {
		if (typeof directory === 'string') {
			yield* unitsOfSkill(plugin, directory, entries, isSurface);
		}
	}
}

/** Whether `directory` is at or below `root` without a hidden directory below `root`, which Codex skips. */
function isFoundBelow(root: string, directory: string) {
	if (!isAtOrBelow(root, directory)) return false;

	const below = directory.slice(root.length + 1);
	return !below.split('/').some(segment => segment.startsWith('.'));
}

/**
 * The `skill` unit holds the body of its `SKILL.md` and every other file of its directory except its
 * metadata. Each other Markdown file is a `doc` unit of its body. A manifest and a file that a
 * declaration names stay surface. Codex can load them into every session.
 */
function* unitsOfSkill(
	plugin: string,
	directory: string,
	entries: Iterable<readonly [string, Uint8Array]>,
	isSurface: (path: string) => boolean,
) {
	const anchor = `${directory}/${SKILL}`;
	const metadata = `${directory}/${SKILL_METADATA}`;
	const names: string[] = [];
	const members: Part[] = [];
	for (const [path, content] of entries) {
		if (path === anchor) {
			const { name, end, text } = parsePluginFile(plugin, path, content, decoded => {
				if (!isUtf8(content)) throw new SkillFrontMatterError('encoding');
				return { ...skillOf(decoded, directory), text: decoded };
			});
			names.push(name);
			// Codex lists a skill by its front matter in every session. Only a body that holds none of
			// it enters the context on demand. Core splits the file as Claude Code does. That split can
			// end the front matter before Codex does at `end`, such as at a `---` inside a value. Such a
			// `SKILL.md` stays surface as a whole.
			if (!isSurface(path)) {
				const { front } = splitFrontMatter(text);
				if (front.length >= end) members.push({ path, part: 'body' });
			}
		} else if (!isSurface(path) && path !== metadata) {
			if (isInert(path)) {
				yield {
					anchor: path,
					kind: 'doc',
					names: [],
					members: [{ path, part: 'body' }],
					includes: [],
					executes: false,
				} satisfies Unit;
			} else {
				members.push({ path, part: 'file' });
			}
		}
	}
	yield { anchor, kind: 'skill', names, members, includes: [], executes: false } satisfies Unit;
}
