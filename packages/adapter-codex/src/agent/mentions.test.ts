import { describe, expect, test } from 'vitest';

import { mentionedSkills } from './mentions.ts';
import type { InstalledSkill } from './plugins/index.ts';

const TRIAGE = {
	kind: 'skill',
	plugin: 'probe',
	name: 'triage-issues',
	excerpt: 'probe:body:skills/triage.v2/SKILL.md',
} as const;

const SKILLS = [{ directory: '', skill: TRIAGE }] satisfies InstalledSkill[];

describe(mentionedSkills, () => {
	test('reads a skill by its qualified name, once for each mention', () => {
		expect.assertions(1);

		expect(
			mentionedSkills('$probe:triage-issues Then $probe:triage-issues.', SKILLS, ['probe']),
		).toStrictEqual({ skills: [TRIAGE, TRIAGE], whole: [] });
	});

	test('reads no skill of a plugin by its plain name', () => {
		expect.assertions(1);

		// Codex qualifies the skill of a plugin with the name of the plugin.
		expect(mentionedSkills('$triage-issues Then reply.', SKILLS, ['probe'])).toStrictEqual({
			skills: [],
			whole: [],
		});
	});

	test.for([
		['has no path', '[$probe:triage-issues] Then reply.'],
		['has a blank path', '[$probe:triage-issues] ( ) Then reply.'],
		['never closes its path', '[$probe:triage-issues](skill://triage Then reply.'],
	] as const)('reads a bracketed mention by its name when it %s', ([, prompt]) => {
		expect.assertions(1);

		expect(mentionedSkills(prompt, SKILLS, ['probe'])).toStrictEqual({
			skills: [TRIAGE],
			whole: [],
		});
	});

	test.for([
		[
			'right after the name',
			'[$probe:triage-issues](skill://triage) Then $probe:triage-issues.',
		],
		[
			'after whitespace',
			'[$probe:triage-issues] \n (skill://triage) Then $probe:triage-issues.',
		],
	] as const)('observes every plugin whole for a mention with a path %s', ([, prompt]) => {
		expect.assertions(1);

		// Codex resolves a linked mention by its path, which the name does not tell.
		expect(mentionedSkills(prompt, SKILLS, ['probe'])).toStrictEqual({
			skills: [TRIAGE],
			whole: ['probe'],
		});
	});

	test('ends a name at the first character that a name cannot hold', () => {
		expect.assertions(1);

		expect(mentionedSkills('($probe:triage-issues), $ alone', SKILLS, ['probe'])).toStrictEqual(
			{
				skills: [TRIAGE],
				whole: [],
			},
		);
	});
});
