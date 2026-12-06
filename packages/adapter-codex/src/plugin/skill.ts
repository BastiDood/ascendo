import { posix } from 'node:path';

import { test as hasFrontMatter } from '@std/front-matter/test';
import { extract } from '@std/front-matter/yaml';
import { z } from 'zod';

export const SKILL = 'SKILL.md';

const SkillFrontMatter = z.looseObject({ name: z.string().trim().min(1) });

/** The directory of each `SKILL.md` below the plugin root, which is a skill directory. */
export function* skillDirectoriesOf(paths: Iterable<string>) {
	for (const path of paths) {
		if (path.endsWith(`/${SKILL}`)) yield posix.dirname(path);
	}
}

/**
 * The name by which Codex lists a skill: the `name` of the front matter of its `SKILL.md`, or the
 * name of its `directory` when that `name` is missing or blank. Codex skips a skill whose front
 * matter does not parse, so the name of such a skill never shows; it gets the name of its directory.
 */
export function skillNameOf(text: string, directory: string) {
	const attrs = frontMatterOf(text);
	try {
		const { name } = SkillFrontMatter.parse(attrs);
		return name;
	} catch (error) {
		if (error instanceof z.ZodError) return posix.basename(directory);
		throw error;
	}
}

/** The attributes of the YAML front matter; absent without one or when it does not parse. */
function frontMatterOf(text: string) {
	if (!hasFrontMatter(text, ['yaml'])) return;
	try {
		const { attrs } = extract(text);
		return attrs;
	} catch (error) {
		if (error instanceof SyntaxError) return;
		throw error;
	}
}
