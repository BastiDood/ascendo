import { isUtf8 } from 'node:buffer';
import { posix } from 'node:path';

import {
	isInert,
	PluginSourceError,
	splitFrontMatter,
	type Part,
	type PluginFiles,
	type PluginScope,
	type Unit,
} from '@ascendo/core/adapter';
import type { JsonObject, JsonValue } from 'type-fest';
import { z } from 'zod';

import { CACHE, isManifest, Manifest, VERSION } from './layout.ts';
import { SKILL, skillDirectoriesOf, skillNameOf } from './skill.ts';

/** The metadata of a skill, which Codex reads when it loads the skill into every session. */
const SKILL_METADATA = 'agents/openai.yaml';

/** The hooks of a plugin, which Codex runs in every session. */
const HOOKS = 'hooks/hooks.json';

/**
 * Where every session reaches the install of a plugin. The marker starts below `CODEX_HOME`, so that it
 * also matches a call that spells the install through `$CODEX_HOME` or relative to it.
 */
const MARKER = `${CACHE.join('/')}/`;

/** Like `readFile(path, 'utf8')`, which the installer uses: invalid bytes become U+FFFD, and a BOM stays. */
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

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

/**
 * How Codex consumes a plugin. Each directory of a `SKILL.md` below the plugin root is a skill, and a
 * nested `SKILL.md` starts its own. Codex has no plugin agents, so every other file is surface.
 */
export function scope({ name, files, entry }: PluginFiles) {
	const declarations = declarationsOf(name, files, entry).toArray();
	const declared = declarations
		.values()
		.flatMap(declaration => declaredPathsOf(declaration))
		.toArray();
	const units = skillUnitsOf(
		name,
		files,
		path => isManifest(path) || isBelowAny(declared, path),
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

/** Each manifest and the entry. A manifest that does not parse as an object is a `PluginSourceError`. */
function* declarationsOf(
	plugin: string,
	files: ReadonlyMap<string, Uint8Array>,
	entry: JsonObject | undefined,
) {
	for (const [path, content] of files) {
		if (isManifest(path)) yield manifestOf(plugin, path, content);
	}
	if (typeof entry !== 'undefined') yield entry;
}

function manifestOf(plugin: string, path: string, content: Uint8Array) {
	try {
		return Manifest.parse(JSON.parse(decoder.decode(content)));
	} catch (error) {
		throw error instanceof SyntaxError || error instanceof z.ZodError
			? new PluginSourceError(plugin, `has a manifest \`${path}\` that does not parse.`, {
					cause: error,
				})
			: error;
	}
}

/**
 * Every path below the plugin root that a declaration names outside its skills and its source, without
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

function* stringsIn(value: JsonValue | undefined): Generator<string> {
	if (typeof value === 'string') {
		yield value;
	} else if (typeof value === 'object' && value !== null) {
		for (const item of Object.values(value)) yield* stringsIn(item);
	}
}

/** The POSIX path below the plugin root that `declared` names; none for a text that names no such path. */
function pluginPathOf(declared: string, acceptsBare: boolean) {
	const slashed = declared.replaceAll('\\', '/');
	if (!acceptsBare && !slashed.startsWith('./')) return [];

	// `posix.normalize` keeps at most one trailing slash.
	const normalized = posix.normalize(`./${slashed}`);
	const path = normalized.endsWith('/') ? normalized.slice(0, -1) : normalized;
	return isOutside(path) ? [] : [path];
}

function isOutside(path: string) {
	switch (path) {
		case '.':
		case '..':
			return true;
		default:
			return path.startsWith('../');
	}
}

/** Whether `path` is a declared path, or a file below one. */
function isBelowAny(declared: readonly string[], path: string) {
	return declared.some(other => path === other || path.startsWith(`${other}/`));
}

/** The `skill` unit and the `doc` units of each skill directory. */
function* skillUnitsOf(
	plugin: string,
	files: ReadonlyMap<string, Uint8Array>,
	isSurface: (path: string) => boolean,
) {
	const directories = new Set(skillDirectoriesOf(files.keys()));
	const owned = Map.groupBy(files, ([path]) => skillDirectoryOf(directories, path));
	for (const [directory, entries] of owned) {
		if (typeof directory === 'string') {
			yield* unitsOfSkill(plugin, directory, entries, isSurface);
		}
	}
}

/**
 * The `skill` unit holds the body of its `SKILL.md` and every other file of its directory except its
 * metadata. Each other Markdown file is a `doc` unit of its body. A manifest and a file that a
 * declaration names stay surface, as Codex can load them into every session.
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
			const text = decoder.decode(content);
			names.push(`${plugin}:${skillNameOf(text, directory)}`);
			if (!isSurface(path) && isBodyOnDemand(content, text)) {
				members.push({ path, part: 'body' });
			}
		} else if (!isSurface(path) && path !== metadata) {
			if (isInert(path)) {
				yield {
					anchor: path,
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
	yield { anchor, names, members, includes: [], executes: false } satisfies Unit;
}

/** The nearest directory of a `SKILL.md` that holds `path`, below the plugin root. */
function skillDirectoryOf(directories: ReadonlySet<string>, path: string) {
	for (
		let directory = posix.dirname(path);
		directory !== '.';
		directory = posix.dirname(directory)
	) {
		if (directories.has(directory)) return directory;
	}
}

/**
 * Codex lists a skill by its front matter in every session, so only a body that holds none of that
 * front matter enters the context on demand. Core splits the file as Claude Code does, which can end
 * the front matter before Codex does, such as at a `---` inside a value. Such a `SKILL.md` stays
 * surface as a whole. So does one that is no UTF-8, which has no halves.
 */
function isBodyOnDemand(content: Uint8Array, text: string) {
	const { front } = splitFrontMatter(text);
	return isUtf8(content) && front.length >= codexFrontMatterEnd(text);
}

/**
 * The length of the front matter of Codex 0.172.0 (`extract_frontmatter` of `codex-rs/skills`) up to
 * the end of its closing line; 0 without one. Its first line and its closing line trim to `---`, with
 * at least one line between them. CRLF becomes LF first, as `splitFrontMatter` does.
 */
function codexFrontMatterEnd(text: string) {
	const lines = linesOf(text.replaceAll('\r\n', '\n'));
	const opening = lines.next();
	if (opening.done === true || !isDelimiter(opening.value.line)) return 0;

	const closing = lines.find(({ line }) => isDelimiter(line));
	return typeof closing === 'undefined' || closing.index === 1 ? 0 : closing.end;
}

/** Each line of `text` with its index and the offset of its end before its `\n`, as `str::lines` splits it. */
function* linesOf(text: string) {
	let start = 0;
	for (let index = 0; ; ++index) {
		const newline = text.indexOf('\n', start);
		const end = newline === -1 ? text.length : newline;
		yield { line: text.slice(start, end), index, end };
		if (newline === -1) return;
		start = newline + 1;
	}
}

/**
 * Whether `line` trims to `---` as a Rust `str::trim` trims it. Rust trims U+0085 but keeps the BOM.
 * JavaScript `trim` does the opposite.
 */
function isDelimiter(line: string) {
	return line.replaceAll('\u0085', ' ').trim() === '---' && !line.includes('\uFEFF');
}
