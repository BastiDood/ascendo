import type { CommandExecutionItem } from '@openai/codex-sdk';
import { describe, expect, test } from 'vitest';

import { invokedOf } from './invoked.ts';
import type { InstalledSkill, PluginSkill } from './plugins/index.ts';

const PLUGIN = String.raw`C:\Temp\ascendo-a\codex\+agents\+state\0fb5\plugins\cache\ascendo\probe\local`;
const PROBE_GREET = {
	kind: 'skill',
	plugin: 'probe',
	name: 'greet',
	excerpt: 'probe:body:skills/greet/SKILL.md',
} satisfies PluginSkill;
const PROBE_SUMMARY = {
	kind: 'skill',
	plugin: 'probe',
	name: 'summary',
	excerpt: 'probe:body:05-business/summary/SKILL.md',
} satisfies PluginSkill;
const PROBE_SURVEY = {
	kind: 'skill',
	plugin: 'probe',
	name: 'survey',
	excerpt: 'probe:body:survey/SKILL.md',
} satisfies PluginSkill;
const PROBE_TRIAGE = {
	kind: 'skill',
	plugin: 'probe',
	name: 'triage-issues',
	excerpt: 'probe:body:skills/triage.v2/SKILL.md',
} satisfies PluginSkill;
const SKILLS = [
	{ directory: String.raw`${PLUGIN}\skills\greet`, skill: PROBE_GREET },
	{ directory: String.raw`${PLUGIN}\05-business\summary`, skill: PROBE_SUMMARY },
	{ directory: String.raw`${PLUGIN}\survey`, skill: PROBE_SURVEY },
	{ directory: String.raw`${PLUGIN}\skills\triage.v2`, skill: PROBE_TRIAGE },
] satisfies InstalledSkill[];
const GREET =
	'C:/Temp/ascendo-a/codex/+agents/+state/0fb5/plugins/cache/ascendo/probe/local/skills/greet/SKILL.md';

describe(invokedOf, () => {
	test('reads the skill of each SKILL.md that a command printed, once', () => {
		expect.assertions(1);

		const items = [
			read(`"powershell.exe" -Command "Get-Content '${GREET}'"`, 'greet'),
			read(`cat ${GREET}`, 'greet'),
			read('cat .agents/skills/local/SKILL.md', '"local"'),
		];

		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, [], items)).toStrictEqual([
			PROBE_GREET,
			{ kind: 'skill', name: 'local' },
		]);
	});

	test('credits a skill at any path of a plugin to that plugin', () => {
		expect.assertions(1);

		const elsewhere = GREET.replace('/skills/greet/', '/05-business/summary/');
		const atRoot = GREET.replace('/skills/greet/', '/survey/');
		const items = [read(`cat ${elsewhere}`, 'summary'), read(`cat ${atRoot}`, 'survey')];

		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, [], items)).toStrictEqual([
			PROBE_SUMMARY,
			PROBE_SURVEY,
		]);
	});

	test('names a skill of a plugin by the name of its front matter, not by its directory', () => {
		expect.assertions(1);

		const triage = GREET.replace('/skills/greet/', '/skills/triage.v2/');
		const items = [read(`cat ${triage}`, 'triage.v2'), read(`cat ${triage}`, 'triage-issues')];

		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, [], items)).toStrictEqual([
			PROBE_TRIAGE,
		]);
	});

	test('counts each skill that the prompt mentioned once, even when the model also read it', () => {
		expect.assertions(1);

		const mentioned = [PROBE_GREET];
		const items = [read(`cat ${GREET}`, 'greet')];

		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, mentioned, items)).toStrictEqual(
			mentioned,
		);
	});

	test('credits only the skill that a joined command names to the plugin', () => {
		expect.assertions(1);

		const command = `cat ${GREET};cat<.agents/skills/local/SKILL.md`;
		const joined = `Get-Content ${GREET},workspace/other/SKILL.md`;
		const items = [read(command, 'local'), read(joined, 'other'), read(command, 'greet')];

		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, [], items)).toStrictEqual([
			{ kind: 'skill', name: 'local' },
			{ kind: 'skill', name: 'other' },
			PROBE_GREET,
		]);
	});

	test('reads a path with backslashes or doubled backslashes', () => {
		expect.assertions(1);

		const native = GREET.replaceAll('/', '\\');
		const items = [
			read(`Get-Content '${native}'`, 'greet'),
			read(`Get-Content '${native.replaceAll('\\', String.raw`\\`)}'`, 'greet'),
		];

		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, [], items)).toStrictEqual([
			PROBE_GREET,
		]);
	});

	test('matches the directory of a plugin in another case only where paths ignore case', () => {
		expect.assertions(2);

		const lower = GREET.replace('C:/Temp/ascendo-a', 'c:/temp/ascendo-a');
		const items = [read(`cat ${lower}`, 'greet')];

		expect(invokedOf({ skills: SKILLS, ignoreCase: true }, [], items)).toStrictEqual([
			PROBE_GREET,
		]);
		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, [], items)).toStrictEqual([
			{ kind: 'skill', name: 'greet' },
		]);
	});

	test('ignores a command that failed, printed another skill, or named a glob', () => {
		expect.assertions(1);

		const items = [
			{ ...read(`cat ${GREET}`, 'greet'), exit_code: 1 },
			{ ...read(`Test-Path ${GREET}`, 'greet'), aggregated_output: 'True' },
			read(`cat ${GREET} other/SKILL.md`, 'greet'),
			read('cat skills/*/SKILL.md', '*'),
		];

		expect(invokedOf({ skills: SKILLS, ignoreCase: false }, [], items)).toStrictEqual([
			PROBE_GREET,
		]);
	});
});

/** A successful command whose output is the front matter of the skill `name`. */
function read(command: string, name: string) {
	return {
		id: command,
		type: 'command_execution',
		command,
		aggregated_output: `---\nname: ${name}\ndescription: Greets.\n---\n`,
		exit_code: 0,
		status: 'completed',
	} satisfies CommandExecutionItem;
}
