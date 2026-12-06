import type { Invoked } from '@ascendo/core/adapter';
import type { CommandExecutionItem, ThreadItem } from '@openai/codex-sdk';

import type { InstalledSkill, PluginSkill } from './plugins/index.ts';

/** The directory name of a skill, before its `SKILL.md`. */
const SKILL = /[^\/\\'"\s*?\[\]\{\}]+(?=[\/\\]+SKILL\.md)/giv;

/** A front matter line `name: <skill>`, quoted or not. */
const NAME_LINE = /^name:[ \t]*["']?(?<name>.*?)["']?[ \t]*$/gmv;

/** Where the skills of a session are, and whether its paths ignore case, as Windows paths do. */
export interface SkillPlaces {
	readonly skills: readonly InstalledSkill[];
	readonly ignoreCase: boolean;
}

/**
 * Each skill that the session ran, once: each skill that the prompt `mentioned` and each skill that
 * the model read. Codex lists its skills to the model. The model runs a skill by reading its
 * `SKILL.md` with a shell command. A skill counts only when the command succeeded and printed the
 * `name` of its front matter. A command that only looked for the file therefore does not count.
 * Codex has no plugin agents. It therefore invokes no agents.
 */
export function invokedOf(
	places: SkillPlaces,
	mentioned: readonly Invoked[],
	items: readonly ThreadItem[],
) {
	const installed = skillsByDirectory(places);
	const invoked = new Map(mentioned.map(skill => [`${skill.plugin ?? ''}:${skill.name}`, skill]));
	for (const item of items) {
		if (item.type !== 'command_execution' || !succeeded(item)) continue;

		for (const { 0: name, index } of item.command.matchAll(SKILL)) {
			const text = comparable(item.command.slice(0, index + name.length), places.ignoreCase);
			const skill: Invoked = skillAtEnd(installed, text) ?? { kind: 'skill', name };
			if (!printsName(item.aggregated_output, skill.name)) continue;

			invoked.set(`${skill.plugin ?? ''}:${skill.name}`, skill);
		}
	}

	return [...invoked.values()];
}

function skillsByDirectory({ skills, ignoreCase }: SkillPlaces) {
	return new Map(
		skills.map(({ directory, skill }) => [comparable(directory, ignoreCase), skill]),
	);
}

/** The installed skill whose directory ends the text; absent for a skill of no plugin. */
function skillAtEnd(installed: ReadonlyMap<string, PluginSkill>, text: string) {
	for (const [directory, skill] of installed) {
		if (text.endsWith(directory)) return skill;
	}
}

function succeeded({ status, exit_code: code }: CommandExecutionItem) {
	return status === 'completed' && code === 0;
}

/** Whether a front matter line of the output names the skill. */
function printsName(output: string, name: string) {
	for (const { groups } of output.matchAll(NAME_LINE)) {
		if (groups?.name === name) return true;
	}
	return false;
}

/**
 * The one spelling of a path. A command of the model writes a Windows path with forward slashes, with
 * backslashes, or with doubled backslashes.
 */
function comparable(path: string, ignoreCase: boolean) {
	const separated = path.replaceAll(/[\/\\]+/gv, '/');
	return ignoreCase ? separated.toLowerCase() : separated;
}
