import { compareCodeUnits } from '@ascendo/adapter/order';
import { PluginParseError, PluginSourceError } from '@ascendo/adapter/plugin';
import type { UnknownRecord } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { scopeOf, SkillNameError, UnsupportedSkillRootError, type CodexPlugin } from './scope.ts';
import { SkillFrontMatterError } from './skill.ts';

const encoder = new TextEncoder();

const SKILL = '---\nname: triage-issues\ndescription: Triage.\n---\nBody.\n';

describe(scopeOf, () => {
	test('splits each SKILL.md into its body and keeps every other file whole', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.codex-plugin/plugin.json': { name: 'probe' },
			'agents/reviewer.md': '---\nname: reviewer\n---\nReview.\n',
			'skills/triage.v2/SKILL.md': SKILL,
			'skills/triage.v2/agents/openai.yaml': 'policy:\n  allow_implicit_invocation: false\n',
			'skills/triage.v2/references/labels.md': '# Labels\n',
			'skills/triage.v2/scripts/triage.py': 'print(1)\n',
			'skills/triage.v2/nested/SKILL.md': '---\ndescription: Nested.\n---\nBody.\n',
			'skills/triage.v2/nested/data.json': '{}\n',
		});
		const { excerpts } = scopeOf(plugin);
		const activation = { kind: 'skill', includes: [], executes: false, surface: false };

		expect(excerpts).toStrictEqual([
			{ path: 'agents/reviewer.md', part: 'file' },
			{
				path: 'skills/triage.v2/SKILL.md',
				part: 'body',
				activation: { ...activation, names: ['triage-issues'] },
			},
			{
				path: 'skills/triage.v2/nested/SKILL.md',
				part: 'body',
				activation: { ...activation, names: ['nested'] },
			},
			{ path: 'skills/triage.v2/nested/data.json', part: 'file' },
			{ path: 'skills/triage.v2/references/labels.md', part: 'file' },
			{ path: 'skills/triage.v2/scripts/triage.py', part: 'file' },
		]);
	});

	test('keeps every file that Codex loads on its own surface', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.app.json': '{}\n',
			'.codex-plugin/migrated-command-skills/go/SKILL.md': SKILL,
			'.mcp.json': '{}\n',
			'hooks/notes.md': '# Hooks\n',
			'mcp.json': '{}\n',
			'scripts/render.py': 'print(1)\n',
			'skills/a/Agents/OpenAI.yaml': 'policy: {}\n',
			'skills/a/SKILL.md': SKILL,
		});

		expect(partsOf(plugin)).toStrictEqual({
			'scripts/render.py': 'file',
			'skills/a/SKILL.md': 'body',
		});
	});

	test('keeps a SKILL.md surface when Codex reads more front matter than the split', () => {
		expect.assertions(1);

		const split = '---\nname: triage\ndescription: before --- after\n---\nBody.\n';
		const agreed = '---  \r\ndescription: Triage.\r\n  ---\r\n\r\nBody.\r\n';

		expect(
			[split, agreed].map(skill => partsOf(pluginOf({ 'skills/a/SKILL.md': skill }))),
		).toStrictEqual([{ 'skills/a/SKILL.md': 'surface body' }, { 'skills/a/SKILL.md': 'body' }]);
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
				'.codex-plugin/plugin.json': manifest,
				'skills/a/SKILL.md': '---\nname: a\ndescription: A.\n---\nBody.\n',
				'skills/a/app.json': '{}\n',
				'skills/a/assets/logo.png': 'png',
				'skills/a/run.py': 'print(1)\n',
				'skills/b/SKILL.md': '---\nname: b\ndescription: B.\n---\nBody.\n',
				'skills/b/notes.md': '# Notes\n',
			}),
			entry: { name: 'probe', source: './' },
		};

		expect(partsOf(plugin)).toStrictEqual({
			'skills/a/SKILL.md': 'body',
			'skills/a/run.py': 'file',
			'skills/b/SKILL.md': 'surface body',
		});
	});

	test('keeps a skill below `.codex-plugin/` surface', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.codex-plugin/SKILL.md': SKILL,
			'.codex-plugin/plugin.json': { name: 'probe', skills: './.codex-plugin' },
		});

		expect(partsOf(plugin)).toStrictEqual({ '.codex-plugin/SKILL.md': 'surface body' });
	});

	test('rejects two skills with one name', () => {
		expect.assertions(2);

		const plugin = pluginOf({ 'skills/a/SKILL.md': SKILL, 'skills/b/SKILL.md': SKILL });

		expect(() => scopeOf(plugin)).toThrow(SkillNameError);
		expect(() => scopeOf(plugin)).toThrow(
			expect.objectContaining({
				skill: 'triage-issues',
				anchors: ['skills/a/SKILL.md', 'skills/b/SKILL.md'],
			}),
		);
	});

	test('lists the hook commands of a manifest and of the marketplace entry', () => {
		expect.assertions(2);

		const hooks = { Stop: [{ hooks: [{ type: 'command', command: 'check' }] }] };
		const inManifest = pluginOf({ '.claude-plugin/plugin.json': { name: 'probe', hooks } });
		expect(scopeOf(inManifest)).toMatchObject({ startup: ['check'] });

		const inEntry = { ...pluginOf({}), entry: { name: 'probe', hooks } };
		expect(scopeOf(inEntry)).toMatchObject({ startup: ['check'] });
	});

	test('lists the skills of an opaque plugin', () => {
		expect.assertions(2);

		const plugin = pluginOf({
			'.claude-plugin/plugin.json': { name: 'probe', hooks: './missing.json' },
			'skills/a/SKILL.md': SKILL,
		});
		expect(scopeOf(plugin)).toMatchObject({ startup: null });
		expect(partsOf(plugin)).toHaveProperty(['skills/a/SKILL.md'], 'body');
	});

	test('starts nothing for what only Claude Code runs', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.claude-plugin/plugin.json': { name: 'probe', lspServers: {}, settings: {} },
			'.lsp.json': '{}\n',
			'bin/tool': 'echo\n',
		});
		expect(scopeOf(plugin)).toMatchObject({ startup: [] });
	});

	test('is opaque when a hook file is missing', () => {
		expect.assertions(1);

		const plugin = pluginOf({
			'.claude-plugin/plugin.json': { name: 'probe', hooks: './config/hooks.json' },
		});
		expect(scopeOf(plugin)).toMatchObject({ startup: null });
	});

	test('rejects a SKILL.md that Codex skips', () => {
		expect.assertions(1);

		const plugin = pluginOf({ 'skills/a/SKILL.md': '---\nname: a\n---\nBody.\n' });

		expect(() => scopeOf(plugin)).toThrow(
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
			'.codex-plugin/plugin.json': { name: 'probe', skills: ['./custom/'] },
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
			const plugin = pluginOf({ '.codex-plugin/plugin.json': manifest });

			expect(() => scopeOf(plugin)).toThrow(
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
		const plugin = pluginOf({ '.codex-plugin/plugin.json': manifest });

		expect(() => scopeOf(plugin)).toThrow(UnsupportedSkillRootError);
	});

	test('reads the skills paths of the marketplace entry without a manifest', () => {
		expect.assertions(2);

		const files = pluginOf({ 'custom/a/SKILL.md': SKILL, 'skills/b/SKILL.md': SKILL });

		expect(skillsOf({ ...files, entry: { name: 'probe', skills: './custom' } })).toStrictEqual([
			'custom/a/SKILL.md',
		]);
		expect(() => scopeOf({ ...files, entry: { name: 'probe', skills: 'custom' } })).toThrow(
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
			'.codex-plugin/plugin.json': { name: 'probe', skills: './custom' },
			'custom/a/SKILL.md': 'Body.\n',
			'plugin.json': { ...agent, name: 'probe' },
			'skills/b/SKILL.md': SKILL,
			'skills/b/nested/SKILL.md': 'Body.\n',
		});

		expect(skillsOf(plugin)).toStrictEqual(['skills/b/SKILL.md']);
	});

	test('rejects a SKILL.md that is no UTF-8', () => {
		expect.assertions(1);

		const bytes = Uint8Array.of(...encoder.encode(SKILL), 0xff);
		const files = new Map([['skills/a/SKILL.md', bytes]]);

		const plugin = {
			name: 'probe',
			directory: 'probe',
			files,
			manifests: new Map<string, UnknownRecord>(),
		};

		expect(() => scopeOf(plugin)).toThrow(
			expect.objectContaining({
				name: PluginParseError.name,
				cause: new SkillFrontMatterError('encoding'),
			}),
		);
	});

	test('reaches the plugin in the cache of CODEX_HOME', () => {
		expect.assertions(1);

		const { roots } = scopeOf(pluginOf({}));
		expect(roots).toStrictEqual([{ marker: 'plugins/cache/ascendo/', path: 'probe/local/' }]);
	});
});

/** A manifest by its path. */
type Manifest = [path: string, manifest: UnknownRecord];

/** The plugin with each file. A file that is an object is a manifest. The scope reads it parsed. */
function pluginOf(contents: Record<string, string | UnknownRecord>) {
	const sorted = Object.entries(contents).toSorted(([a], [b]) => compareCodeUnits(a, b));
	return {
		name: 'probe',
		directory: 'probe',
		files: new Map(
			sorted.map(
				([path, content]) =>
					[
						path,
						typeof content === 'string' ? encoder.encode(content) : new Uint8Array(),
					] as const,
			),
		),
		manifests: new Map(
			sorted.reduce<Manifest[]>((manifests, [path, content]) => {
				if (typeof content === 'object') manifests.push([path, content]);
				return manifests;
			}, []),
		),
	} satisfies CodexPlugin;
}

/** The path of each SKILL.md that names a skill. */
function skillsOf(plugin: CodexPlugin) {
	return scopeOf(plugin)
		.excerpts.values()
		.filter(({ activation }) => typeof activation !== 'undefined')
		.map(({ path }) => path)
		.toArray();
}

/** The part of each excerpt by its path, marked when it is surface. */
function partsOf(plugin: CodexPlugin) {
	return Object.fromEntries(
		scopeOf(plugin)
			.excerpts.values()
			.map(({ path, part, activation }) => [
				path,
				activation?.surface === true ? `surface ${part}` : part,
			]),
	);
}
