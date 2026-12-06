import type { Invoked } from '@ascendo/core/adapter';
import type { CommandExecutionItem, ThreadItem } from '@openai/codex-sdk';

import type { InstalledPlugin } from './plugins/index.ts';

/** The directory name of a skill, before its `SKILL.md`. */
const SKILL = /[^\/\\'"\s*?\[\]\{\}]+(?=[\/\\]+SKILL\.md)/giv;

/** A front matter line `name: <skill>`, quoted or not. */
const NAME_LINE = /^name:[ \t]*["']?(?<name>.*?)["']?[ \t]*$/gmv;

/** Where the skills of a session are, and whether its paths ignore case, as Windows paths do. */
export interface SkillPlaces {
	readonly plugins: readonly InstalledPlugin[];
	readonly ignoreCase: boolean;
}

/**
 * Each skill that the session ran, once. Codex lists its skills to the model, which runs one by
 * reading its `SKILL.md` with a shell command. A skill counts only when the command succeeded and
 * printed the `name` of its front matter, so that a command that only looked for the file does not
 * count. Codex has no plugin agents, so it invokes no agents.
 */
export function invokedOf(places: SkillPlaces, items: readonly ThreadItem[]) {
	const installed = skillsByDirectory(places);
	const invoked = new Map<string, Invoked>();
	for (const item of items) {
		if (item.type !== 'command_execution' || !succeeded(item)) continue;

		for (const { 0: name, index } of item.command.matchAll(SKILL)) {
			const text = comparable(item.command.slice(0, index + name.length), places.ignoreCase);
			const skill = skillAtEnd(installed, text) ?? { kind: 'skill', name };
			if (!printsName(item.aggregated_output, skill.name)) continue;

			invoked.set(`${skill.plugin ?? ''}:${skill.name}`, skill);
		}
	}

	return [...invoked.values()];
}

function skillsByDirectory({ plugins, ignoreCase }: SkillPlaces) {
	const installed = new Map<string, Invoked>();
	for (const { name: plugin, skills } of plugins) {
		for (const { name, directory } of skills) {
			installed.set(comparable(directory, ignoreCase), { kind: 'skill', plugin, name });
		}
	}
	return installed;
}

/** The installed skill whose directory ends the text; absent for a skill of no plugin. */
function skillAtEnd(installed: ReadonlyMap<string, Invoked>, text: string) {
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
