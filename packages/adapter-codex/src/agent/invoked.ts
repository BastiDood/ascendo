import type { Invoked } from '@ascendo/core/adapter';
import type { CommandExecutionItem, ThreadItem } from '@openai/codex-sdk';

import { SKILL } from '#plugin/skill.ts';

import type { InstalledSkill, PluginSkill } from './plugins/index.ts';

/** The front matter line that names a skill. */
const NAME = 'name:';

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

		for (const { name, end } of skillNamesIn(item.command)) {
			const text = comparable(item.command.slice(0, end), places.ignoreCase);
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

/** Whether a front matter line of the output names the skill, quoted or not. */
function printsName(output: string, name: string) {
	const values = new Set([name, `"${name}"`, `'${name}'`]);
	return output
		.replaceAll('\r', '\n')
		.split('\n')
		.some(line => line.startsWith(NAME) && values.has(line.slice(NAME.length).trim()));
}

/**
 * The directory name before each `SKILL.md` of the command and the end of that name. The name ends
 * at one or more path separators before the `SKILL.md`, in any case.
 */
function* skillNamesIn(command: string) {
	for (let index = 0; index < command.length; ++index) {
		if (command.slice(index, index + SKILL.length).toLowerCase() !== SKILL.toLowerCase()) {
			continue;
		}

		let end = index;
		while (isSeparator(command.charAt(end - 1))) --end;
		let start = end;
		while (isNameChar(command.charAt(start - 1))) --start;
		if (end < index && start < end) yield { name: command.slice(start, end), end };
	}
}

/**
 * A character that a directory name in a command can hold. A quote, a glob character, a path
 * separator, and whitespace end the name. So does the start of the command.
 */
function isNameChar(char: string) {
	if (isSeparator(char)) return false;
	switch (char) {
		case "'":
		case '"':
		case '*':
		case '?':
		case '[':
		case ']':
		case '{':
		case '}':
			return false;
		default:
			return char.trim() !== '';
	}
}

function isSeparator(char: string) {
	switch (char) {
		case '/':
		case '\\':
			return true;
		default:
			return false;
	}
}

/**
 * The one spelling of a path. A command of the model writes a Windows path with forward slashes, with
 * backslashes, or with doubled backslashes.
 */
function comparable(path: string, ignoreCase: boolean) {
	let separated = path.replaceAll('\\', '/');
	while (separated.includes('//')) separated = separated.replaceAll('//', '/');
	return ignoreCase ? separated.toLowerCase() : separated;
}
