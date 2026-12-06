import type { CommandExecutionItem } from '@openai/codex-sdk';
import { describe, expect, test } from 'vitest';

import { invokedOf } from './invoked.ts';

const PLUGIN = String.raw`C:\Temp\ascendo-a\codex\agents\+codex\0fb5\.codex\plugins\cache\ascendo\probe\local`;
const PLUGINS = [
	{
		name: 'probe',
		skills: [
			{ name: 'greet', directory: String.raw`${PLUGIN}\skills\greet` },
			{ name: 'summary', directory: String.raw`${PLUGIN}\05-business\summary` },
			{ name: 'survey', directory: String.raw`${PLUGIN}\survey` },
			{ name: 'triage-issues', directory: String.raw`${PLUGIN}\skills\triage.v2` },
		],
	},
];
const GREET =
	'C:/Temp/ascendo-a/codex/agents/+codex/0fb5/.codex/plugins/cache/ascendo/probe/local/skills/greet/SKILL.md';

describe(invokedOf, () => {
	test('reads the skill of each SKILL.md that a command printed, once', () => {
		expect.assertions(1);

		const items = [
			read(`"powershell.exe" -Command "Get-Content '${GREET}'"`, 'greet'),
			read(`cat ${GREET}`, 'greet'),
			read('cat .agents/skills/local/SKILL.md', '"local"'),
		];

		expect(invokedOf({ plugins: PLUGINS, ignoreCase: false }, items)).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'greet' },
			{ kind: 'skill', name: 'local' },
		]);
	});

	test('credits a skill at any path of a plugin to that plugin', () => {
		expect.assertions(1);

		const elsewhere = GREET.replace('/skills/greet/', '/05-business/summary/');
		const atRoot = GREET.replace('/skills/greet/', '/survey/');
		const items = [read(`cat ${elsewhere}`, 'summary'), read(`cat ${atRoot}`, 'survey')];

		expect(invokedOf({ plugins: PLUGINS, ignoreCase: false }, items)).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'summary' },
			{ kind: 'skill', plugin: 'probe', name: 'survey' },
		]);
	});

	test('names a skill of a plugin by the name of its front matter, not by its directory', () => {
		expect.assertions(1);

		const triage = GREET.replace('/skills/greet/', '/skills/triage.v2/');
		const items = [read(`cat ${triage}`, 'triage.v2'), read(`cat ${triage}`, 'triage-issues')];

		expect(invokedOf({ plugins: PLUGINS, ignoreCase: false }, items)).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'triage-issues' },
		]);
	});

	test('credits only the skill that a joined command names to the plugin', () => {
		expect.assertions(1);

		const command = `cat ${GREET};cat<.agents/skills/local/SKILL.md`;
		const joined = `Get-Content ${GREET},workspace/other/SKILL.md`;
		const items = [read(command, 'local'), read(joined, 'other'), read(command, 'greet')];

		expect(invokedOf({ plugins: PLUGINS, ignoreCase: false }, items)).toStrictEqual([
			{ kind: 'skill', name: 'local' },
			{ kind: 'skill', name: 'other' },
			{ kind: 'skill', plugin: 'probe', name: 'greet' },
		]);
	});

	test('reads a path with backslashes or doubled backslashes', () => {
		expect.assertions(1);

		const native = GREET.replaceAll('/', '\\');
		const items = [
			read(`Get-Content '${native}'`, 'greet'),
			read(`Get-Content '${native.replaceAll('\\', String.raw`\\`)}'`, 'greet'),
		];

		expect(invokedOf({ plugins: PLUGINS, ignoreCase: false }, items)).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'greet' },
		]);
	});

	test('matches the directory of a plugin in another case only where paths ignore case', () => {
		expect.assertions(2);

		const lower = GREET.replace('C:/Temp/ascendo-a', 'c:/temp/ascendo-a');
		const items = [read(`cat ${lower}`, 'greet')];

		expect(invokedOf({ plugins: PLUGINS, ignoreCase: true }, items)).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'greet' },
		]);
		expect(invokedOf({ plugins: PLUGINS, ignoreCase: false }, items)).toStrictEqual([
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

		expect(invokedOf({ plugins: PLUGINS, ignoreCase: false }, items)).toStrictEqual([
			{ kind: 'skill', plugin: 'probe', name: 'greet' },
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
