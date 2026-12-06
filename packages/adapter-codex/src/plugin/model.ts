import { isUtf8 } from 'node:buffer';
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
import type { JsonObject } from 'type-fest';
import { z } from 'zod';

import { CACHE, isManifest, VERSION } from './layout.ts';
import { skillNameOf } from './skill.ts';

const SKILL = 'SKILL.md';

/** The metadata of a skill, which Codex reads when it loads the skill into every session. */
const SKILL_METADATA = 'agents/openai.yaml';

/** The hooks of a plugin, which Codex runs in every session. */
const HOOKS = 'hooks/hooks.json';

/**
 * Where every session reaches the install of a plugin. The marker starts below `CODEX_HOME`, so that it
 * also matches a call that spells the install through `$CODEX_HOME` or relative to it.
 */
const MARKER = `${CACHE.join('/')}/`;

/** A manifest or the marketplace entry, which declares the components of a plugin. */
const Declaration = z.record(z.string(), z.json());

type Json = z.infer<ReturnType<typeof z.json>>;

/** The one path of a declaration that Codex also takes without `./`. */
const OnboardingSkill = z
	.looseObject({
		extensions: z.looseObject({
			'com.openai': z.looseObject({ onboardingSkill: z.string() }),
		}),
	})
	.transform(({ extensions }) => extensions['com.openai'].onboardingSkill);

/** Like `readFile(path, 'utf8')`, which the installer uses: invalid bytes become U+FFFD, and a BOM stays. */
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** A Rust `str::trim` trims the Unicode `White_Space` property, which excludes the BOM. */
const OUTER_WHITE_SPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;

/** Two skills of a plugin with one name, which therefore names neither of them alone. */
export class SkillNameError extends PluginSourceError {
	override readonly name = 'SkillNameError';
	readonly skill: string;
	/** The anchors of the two skills, in the order of the files. */
	readonly anchors: readonly [string, string];

	constructor(plugin: string, skill: string, anchors: readonly [string, string]) {
		super(plugin, 'gives one name to two skills.');
		this.skill = skill;
		this.anchors = anchors;
	}
}

/**
 * How Codex consumes a plugin. Each directory of a `SKILL.md` below the plugin root is a skill, and a
 * nested `SKILL.md` starts its own. Codex has no plugin agents, so every other file is surface.
 */
export function model({ name, files, entry }: PluginFiles) {
	const declarations = declarationsOf(files, entry);
	const declared = declaredPathsOf(declarations).toArray();
	const units = skillUnitsOf(name, files, path => isBelowAny(declared, path));

	const names = new Map<string, string>();
	for (const { anchor, names: own } of units) {
		for (const skill of own) {
			const other = names.get(skill);
			if (typeof other !== 'undefined') {
				throw new SkillNameError(name, skill, [other, anchor]);
			}
			names.set(skill, anchor);
		}
	}

	return {
		units,
		executes:
			files.has(HOOKS) ||
			declarations.some(declaration => Object.hasOwn(declaration, 'hooks')),
		roots: [{ marker: MARKER, path: `${name}/${VERSION}/` }],
	} satisfies PluginModel;
}

/** Each manifest that parses as an object, and the entry. Codex reads nothing from any other manifest. */
function declarationsOf(files: ReadonlyMap<string, Uint8Array>, entry: JsonObject | undefined) {
	const declarations = files
		.entries()
		.filter(([path]) => isManifest(path))
		.flatMap(([, content]) => parseDeclaration(decoder.decode(content)))
		.toArray();
	if (typeof entry !== 'undefined') declarations.push(Declaration.parse(entry));
	return declarations;
}

function parseDeclaration(text: string) {
	try {
		return [Declaration.parse(JSON.parse(text))];
	} catch (error) {
		if (error instanceof SyntaxError || error instanceof z.ZodError) return [];
		throw error;
	}
}

/**
 * Every path below the plugin root that a declaration names outside its skills, without `./`. Codex
 * takes a path of a declaration only with `./`, except for the onboarding skill of its extensions.
 */
function* declaredPathsOf(declarations: readonly z.infer<typeof Declaration>[]) {
	for (const declaration of declarations) {
		for (const [key, value] of Object.entries(declaration)) {
			if (!isOnDemand(key)) yield* stringsIn(value).flatMap(text => pluginPathOf(text));
		}
		const onboardingSkill = onboardingSkillOf(declaration);
		if (typeof onboardingSkill !== 'undefined') {
			yield* pluginPathOf(
				onboardingSkill.startsWith('./') ? onboardingSkill : `./${onboardingSkill}`,
			);
		}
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

function* stringsIn(value: Json): Generator<string> {
	if (typeof value === 'string') {
		yield value;
	} else if (Array.isArray(value)) {
		for (const item of value) yield* stringsIn(item);
	} else if (value !== null && typeof value === 'object') {
		for (const item of Object.values(value)) yield* stringsIn(item);
	}
}

/** The POSIX path below the plugin root that a declared `./` path names; none for any other text. */
function pluginPathOf(declared: string) {
	const slashed = declared.replaceAll('\\', '/');
	if (!slashed.startsWith('./')) return [];

	const path = posix.normalize(slashed).replace(/\/+$/u, '');
	return isOutside(path) ? [] : [path];
}

function isOutside(path: string) {
	switch (path) {
		case '.':
		case '..':
			return true;
		default:
			return path.startsWith('../') || path.startsWith('/');
	}
}

/** The onboarding skill of the extensions of Codex; absent without one. */
function onboardingSkillOf(declaration: z.infer<typeof Declaration>) {
	try {
		return OnboardingSkill.parse(declaration);
	} catch (error) {
		if (error instanceof z.ZodError) return;
		throw error;
	}
}

/**
 * The `skill` unit of each skill directory and a `doc` unit for each other Markdown file in it. A skill
 * holds the body of its `SKILL.md` and every other file of its directory except its metadata. A file
 * that a declaration names stays surface, as Codex can load it into every session.
 */
function skillUnitsOf(
	plugin: string,
	files: ReadonlyMap<string, Uint8Array>,
	isDeclared: (path: string) => boolean,
) {
	const directories = new Set(
		files
			.keys()
			.filter(path => path.endsWith(`/${SKILL}`))
			.map(path => posix.dirname(path)),
	);
	const owned = Map.groupBy(
		files.keys().flatMap(path => {
			const directory = skillDirectoryOf(directories, path);
			return typeof directory === 'undefined' ? [] : [{ directory, path }];
		}),
		({ directory }) => directory,
	);

	return owned
		.entries()
		.flatMap(([directory, paths]) => {
			const anchor = `${directory}/${SKILL}`;
			const content = files.get(anchor) ?? new Uint8Array();
			const text = decoder.decode(content);

			const metadata = `${directory}/${SKILL_METADATA}`;
			const members: Part[] = [];
			const units: Unit[] = [
				{
					anchor,
					names: [`${plugin}:${skillNameOf(text, posix.basename(directory))}`],
					members,
					includes: [],
					executes: false,
				},
			];
			if (!isDeclared(anchor) && isBodyOnDemand(content, text)) {
				members.push({ path: anchor, part: 'body' });
			}
			for (const { path } of paths) {
				if (path === anchor || isDeclared(path)) continue;
				if (isInert(path)) {
					units.push({
						anchor: path,
						names: [],
						members: [{ path, part: 'body' }],
						includes: [],
						executes: false,
					});
				} else if (path !== metadata) {
					members.push({ path, part: 'file' });
				}
			}
			return units;
		})
		.toArray();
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

function isDelimiter(line: string) {
	return line.replaceAll(OUTER_WHITE_SPACE, '') === '---';
}

/** Whether `path` is a declared path, or a file below one. */
function isBelowAny(declared: readonly string[], path: string) {
	return declared.some(other => path === other || path.startsWith(`${other}/`));
}
