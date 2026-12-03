import type { Invoked } from '@ascendo/core/adapter';
import type { CommandExecutionItem, ThreadItem } from '@openai/codex-sdk';

import type { InstalledPlugin } from './plugins/index.ts';

/** A directory name in a path: no separator, quote, space, or glob character. */
const NAME = String.raw`[^\/\\'"\s*?\[\]\{\}]+`;

/** The directory name of any other skill, before its `SKILL.md`. */
const ANY_SKILL = new RegExp(String.raw`(?<name>${NAME})[\/\\]SKILL\.md`, 'gv');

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
	const invoked = new Map<string, Invoked>();
	for (const item of items) {
		if (item.type !== 'command_execution' || !succeeded(item)) continue;
		for (const skill of skillsIn(places, item.command)) {
			if (!printsName(item.aggregated_output, skill.name)) continue;
			const plugin = 'plugin' in skill ? skill.plugin : '';
			invoked.set(`${plugin}:${skill.name}`, skill);
		}
	}
	return [...invoked.values()];
}

function succeeded({ status, exit_code: code }: CommandExecutionItem) {
	return status === 'completed' && code === 0;
}

/** A front matter line `name: <skill>`, quoted or not. */
function printsName(output: string, name: string) {
	const escaped = RegExp.escape(name);
	return new RegExp(String.raw`^name:\s*["']?${escaped}["']?\s*$`, 'mv').test(output);
}

/**
 * A `SKILL.md` of an installed plugin names that plugin, as a manifest can list a skill at any path.
 * Any other `SKILL.md` names a skill without a plugin.
 */
function skillsIn({ plugins, ignoreCase }: SkillPlaces, command: string) {
	const flags = ignoreCase ? 'giv' : 'gv';
	const found: Invoked[] = [];
	let rest = separated(command);
	for (const { name: plugin, directory } of plugins) {
		const root = RegExp.escape(separated(directory));
		const pattern = new RegExp(
			String.raw`${root}/(?:${NAME}/)*(?<name>${NAME})/SKILL\.md`,
			flags,
		);
		for (const { groups } of rest.matchAll(pattern)) {
			const name = groups?.name;
			if (typeof name !== 'undefined') found.push({ kind: 'skill', plugin, name });
		}
		rest = rest.replaceAll(pattern, '');
	}
	for (const { groups } of rest.matchAll(ANY_SKILL)) {
		const name = groups?.name;
		if (typeof name !== 'undefined') found.push({ kind: 'skill', name });
	}
	return found;
}

/**
 * One forward slash for each run of separators. A command of the model writes a Windows path with
 * forward slashes, with backslashes, or with doubled backslashes.
 */
function separated(path: string) {
	return path.replaceAll(/[\/\\]+/gv, '/');
}
