import { describe, expect, test } from 'vitest';

import type { InstalledSkill, PluginSkill } from '#agent/plugins/index.ts';

import { indexSkills, SkillRuns, type SkillCommand } from './invoked.ts';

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

describe(SkillRuns, () => {
	test('reads the skill of each SKILL.md that a command printed, once', () => {
		expect.assertions(1);

		const items = [
			read(`"powershell.exe" -Command "Get-Content '${GREET}'"`, 'greet'),
			read(`cat ${GREET}`, 'greet'),
			read('cat .agents/skills/local/SKILL.md', '"local"'),
		];

		expect(runsOf(items)).toStrictEqual([
			{ ...PROBE_GREET, threadId: 'root' },
			{ kind: 'skill', name: 'local', threadId: 'root' },
		]);
	});

	test('credits a skill at any path of a plugin to that plugin', () => {
		expect.assertions(1);

		const elsewhere = GREET.replace('/skills/greet/', '/05-business/summary/');
		const atRoot = GREET.replace('/skills/greet/', '/survey/');
		const items = [read(`cat ${elsewhere}`, 'summary'), read(`cat ${atRoot}`, 'survey')];

		expect(runsOf(items)).toStrictEqual([
			{ ...PROBE_SUMMARY, threadId: 'root' },
			{ ...PROBE_SURVEY, threadId: 'root' },
		]);
	});

	test('names a skill of a plugin by the name of its front matter, not by its directory', () => {
		expect.assertions(1);

		const triage = GREET.replace('/skills/greet/', '/skills/triage.v2/');
		const items = [read(`cat ${triage}`, 'triage.v2'), read(`cat ${triage}`, 'triage-issues')];
		expect(runsOf(items)).toStrictEqual([{ ...PROBE_TRIAGE, threadId: 'root' }]);
	});

	test('counts a skill that Codex added to the conversation once, even when the model also read it', () => {
		expect.assertions(1);

		const runs = new SkillRuns(indexSkills({ skills: SKILLS, ignoreCase: false }), 'root');
		runs.addInjected(skillText('greet', GREET.replaceAll('/', '\\')));
		runs.addCommand(read(`cat ${GREET}`, 'greet'));
		runs.addInjected(skillText('local', '/home/.agents/skills/local/SKILL.md'));

		expect(runs.values().toArray()).toStrictEqual([
			{ ...PROBE_GREET, threadId: 'root' },
			{ kind: 'skill', name: 'local', threadId: 'root' },
		]);
	});

	test('credits only the skill that a joined command names to the plugin', () => {
		expect.assertions(1);

		const command = `cat ${GREET};cat<.agents/skills/local/SKILL.md`;
		const joined = `Get-Content ${GREET},workspace/other/SKILL.md`;
		const items = [read(command, 'local'), read(joined, 'other'), read(command, 'greet')];

		expect(runsOf(items)).toStrictEqual([
			{ kind: 'skill', name: 'local', threadId: 'root' },
			{ kind: 'skill', name: 'other', threadId: 'root' },
			{ ...PROBE_GREET, threadId: 'root' },
		]);
	});

	test('reads a path with backslashes or doubled backslashes', () => {
		expect.assertions(1);

		const native = GREET.replaceAll('/', '\\');
		const items = [
			read(`Get-Content '${native}'`, 'greet'),
			read(`Get-Content '${native.replaceAll('\\', String.raw`\\`)}'`, 'greet'),
		];

		expect(runsOf(items)).toStrictEqual([{ ...PROBE_GREET, threadId: 'root' }]);
	});

	test('matches the directory of a plugin in another case only where paths ignore case', () => {
		expect.assertions(2);

		const lower = GREET.replace('C:/Temp/ascendo-a', 'c:/temp/ascendo-a');
		const items = [read(`cat ${lower}`, 'greet')];
		expect(runsOf(items, true)).toStrictEqual([{ ...PROBE_GREET, threadId: 'root' }]);
		expect(runsOf(items)).toStrictEqual([{ kind: 'skill', name: 'greet', threadId: 'root' }]);
	});

	test('ignores a command that failed, printed another skill, or named a glob', () => {
		expect.assertions(1);

		const items = [
			{ ...read(`cat ${GREET}`, 'greet'), exit_code: 1 },
			{ ...read(`Test-Path ${GREET}`, 'greet'), aggregated_output: 'True' },
			read(`cat ${GREET} other/SKILL.md`, 'greet'),
			read('cat skills/*/SKILL.md', '*'),
		];

		expect(runsOf(items)).toStrictEqual([{ ...PROBE_GREET, threadId: 'root' }]);
	});
});

test('reads no skill in a text that only names its file', () => {
	expect.assertions(1);

	const runs = new SkillRuns(indexSkills({ skills: SKILLS, ignoreCase: false }), 'root');
	runs.addInjected(`See ${GREET}.`);
	expect(runs.values().toArray()).toStrictEqual([]);
});

/** The text of a skill as Codex adds it to a thread. */
function skillText(name: string, path: string) {
	return `${path}\n---\nname: ${name}\ndescription: Greets.\n---\nGreet.`;
}

function runsOf(commands: Iterable<SkillCommand>, ignoreCase = false) {
	const runs = new SkillRuns(indexSkills({ skills: SKILLS, ignoreCase }), 'root');
	for (const command of commands) runs.addCommand(command);
	return runs.values().toArray();
}

/** A successful command whose output is the front matter of the skill `name`. */
function read(command: string, name: string) {
	return {
		command: [command],
		aggregated_output: `---\nname: ${name}\ndescription: Greets.\n---\n`,
		exit_code: 0,
		status: 'completed',
	} satisfies SkillCommand;
}
