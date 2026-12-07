import {
	compareCodeUnits,
	PluginParseError,
	PluginSourceError,
	type PluginFiles,
} from '@ascendo/core/adapter';
import { describe, expect, test } from 'vitest';

import { scope, SkillNameError, UnsupportedSkillRootError } from './scope.ts';
import { SkillFrontMatterError } from './skill.ts';

const encoder = new TextEncoder();

const SKILL = '---\nname: triage-issues\ndescription: Triage.\n---\nBody.\n';

describe(scope, () => {
	test('scopes skills and docs, and leaves every other file surface', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.codex-plugin/plugin.json': JSON.stringify({ name: 'probe' }),
			'agents/reviewer.md': '---\nname: reviewer\n---\nReview.\n',
			'skills/triage.v2/SKILL.md': SKILL,
			'skills/triage.v2/agents/openai.yaml': 'policy:\n  allow_implicit_invocation: false\n',
			'skills/triage.v2/references/labels.md': '# Labels\n',
			'skills/triage.v2/scripts/triage.py': 'print(1)\n',
			'skills/triage.v2/nested/SKILL.md': '---\ndescription: Nested.\n---\nBody.\n',
			'skills/triage.v2/nested/data.json': JSON.stringify({}),
		});

		const { units } = scope(plugin);

		expect(
			units.toSorted(({ anchor: a }, { anchor: b }) => compareCodeUnits(a, b)),
		).toStrictEqual([
			{
				anchor: 'skills/triage.v2/SKILL.md',
				names: ['probe:triage-issues'],
				members: [
					{ path: 'skills/triage.v2/SKILL.md', part: 'body' },
					{ path: 'skills/triage.v2/scripts/triage.py', part: 'file' },
				],
				includes: [],
				executes: false,
			},
			{
				anchor: 'skills/triage.v2/nested/SKILL.md',
				names: ['probe:nested'],
				members: [
					{ path: 'skills/triage.v2/nested/SKILL.md', part: 'body' },
					{ path: 'skills/triage.v2/nested/data.json', part: 'file' },
				],
				includes: [],
				executes: false,
			},
			{
				anchor: 'skills/triage.v2/references/labels.md',
				names: [],
				members: [{ path: 'skills/triage.v2/references/labels.md', part: 'body' }],
				includes: [],
				executes: false,
			},
		]);
	});

	test('keeps a SKILL.md surface when Codex reads more front matter than the split', () => {
		expect.assertions(2);

		const split = '---\nname: triage\ndescription: before --- after\n---\nBody.\n';
		const agreed = '---  \r\ndescription: Triage.\r\n  ---\r\n\r\nBody.\r\n';
		const { units: unsplit } = scope(pluginOf({ 'skills/a/SKILL.md': split }));
		const { units: whole } = scope(pluginOf({ 'skills/a/SKILL.md': agreed }));

		expect(unsplit[0]?.members).toStrictEqual([]);
		expect(whole[0]?.members).toStrictEqual([{ path: 'skills/a/SKILL.md', part: 'body' }]);
	});

	test('keeps every file that a declaration names outside its skills surface', () => {
		expect.assertions(1);

		const manifest = {
			name: 'probe',
			skills: './skills/',
			apps: './skills/a/app.json',
			interface: { logo: String.raw`.\skills\a\assets`, description: 'skills/a/run.py' },
			extensions: { 'com.openai': { onboardingSkill: 'skills/b' } },
		};
		const plugin = {
			...pluginOf({
				'.codex-plugin/plugin.json': JSON.stringify(manifest),
				'skills/a/SKILL.md': '---\nname: a\ndescription: A.\n---\nBody.\n',
				'skills/a/app.json': JSON.stringify({}),
				'skills/a/assets/logo.png': 'png',
				'skills/a/run.py': 'print(1)\n',
				'skills/b/SKILL.md': '---\nname: b\ndescription: B.\n---\nBody.\n',
				'skills/b/notes.md': '# Notes\n',
			}),
			entry: { name: 'probe', source: './' },
		};
		const { units } = scope(plugin);

		const sorted = units.toSorted(({ anchor: a }, { anchor: b }) => compareCodeUnits(a, b));

		expect(sorted.map(({ anchor, members }) => ({ anchor, members }))).toStrictEqual([
			{
				anchor: 'skills/a/SKILL.md',
				members: [
					{ path: 'skills/a/SKILL.md', part: 'body' },
					{ path: 'skills/a/run.py', part: 'file' },
				],
			},
			{ anchor: 'skills/b/SKILL.md', members: [] },
		]);
	});

	test('keeps a manifest in a skill directory surface', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.codex-plugin/SKILL.md': SKILL,
			'.codex-plugin/plugin.json': JSON.stringify({
				name: 'probe',
				skills: './.codex-plugin',
			}),
		});
		const { units } = scope(plugin);

		expect(units[0]?.members).toStrictEqual([{ path: '.codex-plugin/SKILL.md', part: 'body' }]);
	});

	test('rejects two skills with one name', () => {
		expect.assertions(2);

		const plugin = pluginOf({ 'skills/a/SKILL.md': SKILL, 'skills/b/SKILL.md': SKILL });

		expect(() => scope(plugin)).toThrow(SkillNameError);
		expect(() => scope(plugin)).toThrow(
			expect.objectContaining({
				skill: 'probe:triage-issues',
				anchors: ['skills/a/SKILL.md', 'skills/b/SKILL.md'],
			}),
		);
	});

	test('executes when the plugin declares hooks', () => {
		expect.assertions(4);

		const skill = { 'skills/a/SKILL.md': SKILL };
		const hooks = JSON.stringify({ name: 'probe', hooks: './config/hooks.json' });
		const entry = { name: 'probe', hooks: './hooks.json' };

		expect(executesWith(pluginOf(skill))).toBe(false);
		expect(executesWith(pluginOf({ ...skill, 'hooks/hooks.json': JSON.stringify({}) }))).toBe(
			true,
		);
		expect(executesWith(pluginOf({ ...skill, '.claude-plugin/plugin.json': hooks }))).toBe(
			true,
		);
		expect(executesWith({ ...pluginOf(skill), entry })).toBe(true);
	});

	test.for([
		['no JSON', 'Not JSON.'],
		['no object', JSON.stringify(['probe'])],
	] as const)('rejects a manifest that is %s', ([, text]) => {
		expect.assertions(2);

		// Core reads no Cursor manifest. Only the scope of Codex therefore checks it.
		const plugin = pluginOf({ '.cursor-plugin/plugin.json': text });

		expect(() => scope(plugin)).toThrow(PluginSourceError);
		expect(() => scope(plugin)).toThrow(
			'Plugin probe has the file `.cursor-plugin/plugin.json`, which does not parse.',
		);
	});

	test('rejects a SKILL.md that Codex skips', () => {
		expect.assertions(1);

		const plugin = pluginOf({ 'skills/a/SKILL.md': '---\nname: a\n---\nBody.\n' });

		expect(() => scope(plugin)).toThrow(
			expect.objectContaining({ name: PluginParseError.name, path: 'skills/a/SKILL.md' }),
		);
	});

	test('keeps a SKILL.md outside the skill roots as a plain file', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'assets/template/SKILL.md': 'Body.\n',
			'skills/a/SKILL.md': SKILL,
		});

		expect(skillsOf(plugin)).toStrictEqual(['skills/a/SKILL.md']);
	});

	test('finds skills only below the skills paths of the manifest', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.codex-plugin/plugin.json': JSON.stringify({ name: 'probe', skills: ['./custom/'] }),
			'custom/a/SKILL.md': SKILL,
			'skills/b/SKILL.md': 'Body.\n',
		});

		expect(skillsOf(plugin)).toStrictEqual(['custom/a/SKILL.md']);
	});

	test.for(['bare', './../outside', './', './C:/skills', 7, ['./a', 7]] as const)(
		'rejects the skills paths %j, which Codex ignores',
		skills => {
			expect.assertions(1);

			const manifest = { name: 'probe', skills };
			const plugin = pluginOf({ '.codex-plugin/plugin.json': JSON.stringify(manifest) });

			expect(() => scope(plugin)).toThrow(
				expect.objectContaining({
					name: PluginParseError.name,
					path: '.codex-plugin/plugin.json',
				}),
			);
		},
	);

	test('rejects the plugin root as a skill root', () => {
		expect.assertions(1);

		const manifest = { name: 'probe', skills: './.' };
		const plugin = pluginOf({ '.codex-plugin/plugin.json': JSON.stringify(manifest) });

		expect(() => scope(plugin)).toThrow(UnsupportedSkillRootError);
	});

	test('reads the skills paths of the marketplace entry without a manifest', () => {
		expect.assertions(2);

		const files = pluginOf({ 'custom/a/SKILL.md': SKILL, 'skills/b/SKILL.md': SKILL });

		expect(skillsOf({ ...files, entry: { name: 'probe', skills: './custom' } })).toStrictEqual([
			'custom/a/SKILL.md',
		]);
		expect(() => scope({ ...files, entry: { name: 'probe', skills: 'custom' } })).toThrow(
			expect.objectContaining({ name: PluginSourceError.name }),
		);
	});

	test('skips a skill below a hidden directory of a skill root', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'skills/.drafts/a/SKILL.md': 'Body.\n',
			'skills/b/SKILL.md': SKILL,
		});

		expect(skillsOf(plugin)).toStrictEqual(['skills/b/SKILL.md']);
	});

	test('finds the skills of an Agent Plugin only in the direct children of `skills`', () => {
		expect.assertions(1);

		const agent = { $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json' };
		const plugin = pluginOf({
			'.codex-plugin/plugin.json': JSON.stringify({ name: 'probe', skills: './custom' }),
			'custom/a/SKILL.md': 'Body.\n',
			'plugin.json': JSON.stringify({ ...agent, name: 'probe' }),
			'skills/b/SKILL.md': SKILL,
			'skills/b/nested/SKILL.md': 'Body.\n',
		});

		expect(skillsOf(plugin)).toStrictEqual(['skills/b/SKILL.md']);
	});

	test('rejects a SKILL.md that is no UTF-8', () => {
		expect.assertions(1);

		const bytes = Uint8Array.of(...encoder.encode(SKILL), 0xff);
		const files = new Map([['skills/a/SKILL.md', bytes]]);

		expect(() => scope({ name: 'probe', directory: 'probe', files })).toThrow(
			expect.objectContaining({
				name: PluginParseError.name,
				cause: new SkillFrontMatterError('encoding'),
			}),
		);
	});

	test('reaches the plugin in the cache of CODEX_HOME', () => {
		expect.assertions(1);

		const { roots } = scope(pluginOf({}));

		expect(roots).toStrictEqual([{ marker: 'plugins/cache/ascendo/', path: 'probe/local/' }]);
	});
});

function pluginOf(texts: Record<string, string>) {
	const files = new Map(
		Object.entries(texts)
			.toSorted(([a], [b]) => compareCodeUnits(a, b))
			.map(([path, text]) => [path, encoder.encode(text)] as const),
	);
	return { name: 'probe', directory: 'probe', files };
}

/** The anchor of each skill unit. A doc unit names no skill. */
function skillsOf(plugin: PluginFiles) {
	const { units } = scope(plugin);
	return units.flatMap(({ anchor, names }) => (names.length > 0 ? [anchor] : []));
}

function executesWith(plugin: PluginFiles) {
	const { executes } = scope(plugin);
	return executes;
}
