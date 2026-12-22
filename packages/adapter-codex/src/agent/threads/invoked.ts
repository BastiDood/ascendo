import type { Invoked } from '@ascendo/core/harness';

import type { InstalledSkill, PluginSkill } from '#agent/plugins/index.ts';
import { SKILL } from '#plugin/skill.ts';

/** A command that Codex ran, as its rollout holds it. */
export interface SkillCommand {
	readonly command: readonly string[];
	readonly status: string;
	readonly exit_code?: number | null | undefined;
	readonly aggregated_output?: string | null | undefined;
}

/** The front matter line that names a skill. */
const NAME = 'name:';

/** Where the skills of a session are and whether its paths ignore case. Windows paths ignore case. */
export interface SkillPlaces {
	readonly skills: Iterable<InstalledSkill>;
	readonly ignoreCase: boolean;
}

/** The skills by directory. Every thread of a session shares them. */
interface SkillIndex {
	readonly installed: ReadonlyMap<string, PluginSkill>;
	readonly ignoreCase: boolean;
}

export function indexSkills({ skills, ignoreCase }: SkillPlaces) {
	const installed = new Map(
		Iterator.from(skills).map(({ directory, skill }) => [
			comparable(directory, ignoreCase),
			skill,
		]),
	);
	return { installed, ignoreCase } satisfies SkillIndex;
}

/**
 * Each skill that one thread ran, once. Codex adds the text of a skill that a prompt mentions. It lists
 * its other skills to the model. The model runs such a skill by reading its `SKILL.md` with a shell
 * command. Codex has no plugin agents. It therefore invokes no agents.
 */
export class SkillRuns {
	readonly #index: SkillIndex;
	readonly #threadId: string;
	readonly #runs = new Map<string, Invoked>();

	constructor(index: SkillIndex, threadId: string) {
		this.#index = index;
		this.#threadId = threadId;
	}

	/** Codex adds the path and the whole text of a skill that a prompt mentions. */
	addInjected(text: string) {
		this.#addNamed(text, text);
	}

	/** A command counts only when it succeeded. */
	addCommand({ command, status, exit_code: code, aggregated_output: output }: SkillCommand) {
		if (status !== 'completed' || code !== 0 || typeof output !== 'string') return;
		this.#addNamed(command.join(' '), output);
	}

	/**
	 * Each skill whose `SKILL.md` the text names counts when `printed` holds the `name` of its front matter.
	 * A command that only looked for the file therefore does not count.
	 */
	#addNamed(text: string, printed: string) {
		const { installed, ignoreCase } = this.#index;
		let names: ReadonlySet<string> | undefined;
		for (const { name, end } of skillNamesIn(text)) {
			const skill: Invoked = skillAtEnd(
				installed,
				comparable(text.slice(0, end), ignoreCase),
			) ?? {
				kind: 'skill',
				name,
			};
			names ??= printedNames(printed);
			if (names.has(skill.name)) this.#add(skill);
		}
	}

	values() {
		return this.#runs.values();
	}

	#add(skill: Invoked) {
		const key = `${skill.plugin ?? ''}:${skill.name}`;
		if (!this.#runs.has(key)) this.#runs.set(key, { ...skill, threadId: this.#threadId });
	}
}

/** The installed skill whose directory ends the text; absent for a skill of no plugin. */
function skillAtEnd(installed: ReadonlyMap<string, PluginSkill>, text: string) {
	for (const [directory, skill] of installed) {
		if (text.endsWith(directory)) return skill;
	}
}

/** Each name that a front matter line of the output gives a skill, quoted or not. */
function printedNames(output: string) {
	const names = new Set<string>();
	for (const line of output.replaceAll('\r', '\n').split('\n')) {
		if (!line.startsWith(NAME)) continue;

		const value = line.slice(NAME.length).trim();
		names.add(value);
		const quote = value.charAt(0);
		if (value.length >= 2 && isQuote(quote) && value.endsWith(quote)) {
			names.add(value.slice(1, -1));
		}
	}
	return names;
}

function isQuote(char: string) {
	switch (char) {
		case '"':
		case "'":
			return true;
		default:
			return false;
	}
}

/**
 * The directory name before each `SKILL.md` of the command and the end of that name. The name ends
 * at one or more path separators before the `SKILL.md`. `SKILL.md` matches in any letter case.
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
