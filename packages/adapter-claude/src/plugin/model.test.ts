import { compareCodeUnits, type Unit } from '@ascendo/core/adapter';
import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { AgentAttributes, Attributes } from './front.ts';
import { modelOf, type Plugin, type Reader } from './model.ts';

const MANIFEST = '.claude-plugin/plugin.json';
const NONE = {
	name: '',
	described: false,
	paths: false,
	hooks: false,
	invocable: true,
	skills: [],
};

const SKILL = markdown({ name: 'triage-issues', described: true });
const DESCRIBED = markdown({ described: true });

describe(modelOf, () => {
	test('rejects a plugin that Claude Code would name by another directory', () => {
		expect.assertions(1);

		expect(() => modelOf(pluginOf({}, { directory: 'other' }))).toThrow(
			expect.objectContaining({
				name: 'PluginDirectoryError',
				plugin: 'probe',
				directory: 'other',
			}),
		);
	});

	test('accepts a plugin that a manifest or an entry names or that is in its own directory', () => {
		expect.assertions(3);

		expect(() =>
			modelOf(pluginOf({ manifests: { [MANIFEST]: {} } }, { directory: 'other' })),
		).not.toThrow();
		expect(() =>
			modelOf(pluginOf({}, { directory: 'other', entry: { name: 'probe' } })),
		).not.toThrow();
		expect(() => modelOf(pluginOf({}))).not.toThrow();
	});

	test('names a skill by its sanitized directory and by the name of its front matter', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf({
				documents: {
					'skills/triage.v2/SKILL.md': SKILL,
					'skills/review/SKILL.md': markdown({ name: 'probe:review', described: true }),
				},
			}),
		);

		expect(byAnchor(units, 'names')).toStrictEqual({
			'skills/review/SKILL.md': ['probe:review'],
			'skills/triage.v2/SKILL.md': ['probe:triage-v2', 'probe:triage-issues'],
		});
	});

	test('names the one skill of `skills/SKILL.md` by its front matter and no skill below it', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf({
				documents: {
					'skills/SKILL.md': markdown({ name: 'probe:Root Skill', described: true }),
					'skills/inner/SKILL.md': SKILL,
				},
			}),
		);

		expect(byAnchor(units, 'names')).toStrictEqual({
			'skills/SKILL.md': ['probe:Root-Skill', 'probe:Root Skill'],
			'skills/inner/SKILL.md': [],
		});
	});

	test('names an agent by its front matter or its stem below its namespace', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf({
				documents: {
					'agents/reviewer.md': markdown({ name: 'code-reviewer', described: true }),
					'agents/lint.v2 x.md': DESCRIBED,
					'agents/team/helper.md': DESCRIBED,
				},
			}),
		);

		expect(byAnchor(units, 'names')).toStrictEqual({
			'agents/lint.v2 x.md': ['probe:lint.v2 x'],
			'agents/reviewer.md': ['probe:code-reviewer'],
			'agents/team/helper.md': ['probe:team:helper'],
		});
	});

	test('names a command by its stem below its namespace and a skill below `commands/` by its directory', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf({
				documents: {
					'commands/hello.md': DESCRIBED,
					'commands/git/commit.md': markdown({ name: 'ci', described: true }),
					'commands/git/release.v1/SKILL.md': DESCRIBED,
				},
			}),
		);

		expect(byAnchor(units, 'names')).toStrictEqual({
			'commands/git/commit.md': ['probe:git:commit', 'probe:git:ci'],
			'commands/git/release.v1/SKILL.md': ['probe:git:release.v1'],
			'commands/hello.md': ['probe:hello'],
		});
	});

	test('gives a skill its body and the other files of its directory and each other Markdown file there a doc', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf({
				documents: {
					'skills/triage/SKILL.md': SKILL,
					'skills/triage/references/labels.md': markdown({}),
					'skills/triage/deep/SKILL.md': SKILL,
					'skills/loose/deep/SKILL.md': SKILL,
					'commands/greet/SKILL.md': DESCRIBED,
					'commands/greet/notes.md': markdown({}),
					'README.md': markdown({}),
				},
				others: [
					'skills/triage/labels.json',
					'skills/triage/scripts/run.sh',
					'skills/triage/deep/tool.py',
					'commands/greet/NOTES.MD',
					'commands/greet/inner/SKILL.MD',
				],
			}),
		);

		expect(byAnchor(units, 'members')).toStrictEqual({
			'commands/greet/SKILL.md': [
				{ path: 'commands/greet/SKILL.md', part: 'body' },
				{ path: 'commands/greet/NOTES.MD', part: 'file' },
				{ path: 'commands/greet/inner/SKILL.MD', part: 'file' },
			],
			'commands/greet/notes.md': [{ path: 'commands/greet/notes.md', part: 'body' }],
			'skills/triage/SKILL.md': [
				{ path: 'skills/triage/SKILL.md', part: 'body' },
				{ path: 'skills/triage/deep/tool.py', part: 'file' },
				{ path: 'skills/triage/labels.json', part: 'file' },
				{ path: 'skills/triage/scripts/run.sh', part: 'file' },
			],
			'skills/triage/deep/SKILL.md': [{ path: 'skills/triage/deep/SKILL.md', part: 'body' }],
			'skills/triage/references/labels.md': [
				{ path: 'skills/triage/references/labels.md', part: 'body' },
			],
		});
	});

	const SKILLS = Object.fromEntries(
		Array.from({ length: 33 }, (_, index) => [`skills/s${index}/SKILL.md`, DESCRIBED]),
	);
	const REJECTED = [
		{
			label: 'two spellings below `commands/`',
			path: 'commands/pair',
			problem: 'duplicate',
			files: {
				documents: {
					'commands/pair/SKILL.md': DESCRIBED,
					'commands/pair/skill.md': DESCRIBED,
				},
			},
		},
		{
			label: 'upper-case extension below `commands/`',
			path: 'commands/upper/SKILL.MD',
			problem: 'extension',
			files: { others: ['commands/upper/SKILL.MD'] },
		},
		{
			label: 'lower-case skill file',
			path: 'skills/lower/skill.md',
			problem: 'inexact',
			files: { documents: { 'skills/lower/skill.md': DESCRIBED } },
		},
		{
			label: 'lower-case skill file in `skills/`',
			path: 'skills/skill.md',
			problem: 'inexact',
			files: {
				documents: { 'skills/skill.md': DESCRIBED, 'skills/x/SKILL.md': DESCRIBED },
			},
		},
		{
			label: 'upper-case extension below `skills/`',
			path: 'skills/upper/SKILL.MD',
			problem: 'extension',
			files: { others: ['skills/upper/SKILL.MD'] },
		},
		{
			label: 'command extension',
			path: 'commands/deploy.MD',
			problem: 'extension',
			files: { others: ['commands/deploy.MD'] },
		},
		{
			label: 'agent extension',
			path: 'agents/a.Md',
			problem: 'extension',
			files: { others: ['agents/a.Md'] },
		},
		{
			label: 'miscased `skills/`',
			path: 'Skills/x/SKILL.md',
			problem: 'case',
			files: { documents: { 'Skills/x/SKILL.md': DESCRIBED } },
		},
		{
			label: 'lower-case root skill file',
			path: 'skill.md',
			problem: 'inexact',
			files: { documents: { 'skill.md': DESCRIBED } },
		},
		{
			label: 'miscased `settings.json`',
			path: 'Settings.json',
			problem: 'case',
			files: { others: ['Settings.json'] },
		},
		{
			label: 'preload of no unit',
			path: 'agents/a.md',
			problem: 'preload',
			files: {
				documents: {
					'agents/a.md': markdown({ described: true, skills: ['elsewhere'] }),
				},
			},
		},
		{
			label: 'preload of two units',
			path: 'agents/a.md',
			problem: 'preload',
			files: {
				documents: {
					'skills/x/SKILL.md': markdown({ name: 'dup', described: true }),
					'skills/dup/SKILL.md': DESCRIBED,
					'agents/a.md': markdown({ described: true, skills: ['dup'] }),
				},
			},
		},
		{
			label: 'preload of `*`',
			path: 'agents/a.md',
			problem: 'preload',
			files: {
				documents: {
					'skills/x/SKILL.md': DESCRIBED,
					'agents/a.md': markdown({ described: true, skills: ['*'] }),
				},
			},
		},
		{
			label: 'preload of a unit without a description',
			path: 'agents/a.md',
			problem: 'preload',
			files: {
				documents: {
					'skills/x/SKILL.md': markdown({}),
					'agents/a.md': markdown({ described: true, skills: ['x'] }),
				},
			},
		},
		{
			label: 'miscased directory in a plugin that runs code',
			path: 'Skills/x/SKILL.md',
			problem: 'case',
			files: {
				documents: { 'Skills/x/SKILL.md': DESCRIBED },
				others: ['hooks/hooks.json'],
			},
		},
		{
			label: 'preload of a unit that the model cannot invoke',
			path: 'agents/a.md',
			problem: 'preload',
			files: {
				documents: {
					'skills/x/SKILL.md': markdown({ described: true, invocable: false }),
					'agents/a.md': markdown({ described: true, skills: ['x'] }),
				},
			},
		},
		{
			label: 'more preloads than Claude Code takes',
			path: 'agents/a.md',
			problem: 'limit',
			files: {
				documents: {
					...SKILLS,
					'agents/a.md': markdown({
						described: true,
						skills: Object.keys(SKILLS).map((_, index) => `s${index}`),
					}),
				},
			},
		},
		{
			label: '`agent` setting of no agent',
			path: 'settings.json',
			problem: 'agent',
			files: { documents: { 'agents/a.md': DESCRIBED }, settings: { agent: 'b' } },
		},
	];

	test.for(REJECTED)(
		'rejects a file that Claude Code reads otherwise than written: $label',
		({ path, problem, files }) => {
			expect.assertions(1);

			expect(() => modelOf(pluginOf(files))).toThrow(
				expect.objectContaining({ name: 'PluginFileError', path, problem }),
			);
		},
	);

	test('reads no front matter of a doc or of Markdown that Claude Code never loads', () => {
		expect.assertions(1);

		const plugin = pluginOf({ documents: { 'skills/a/SKILL.md': SKILL } });
		const unread = ['skills/a/notes.md', 'README.md', 'SKILL.md', 'skills/x/y/SKILL.md'];

		expect(() =>
			modelOf({
				...plugin,
				paths: [...plugin.paths, ...unread],
				documents: new Map([
					...plugin.documents,
					...unread.map(path => {
						const reader = {
							prompt: () => expect.unreachable(),
							agent: () => expect.unreachable(),
						} satisfies Reader;
						return [path, reader] as const;
					}),
				]),
			}),
		).not.toThrow();
	});

	test('leaves the body of a skill surface when Claude Code loads it for `paths` or describes it by its body', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf({
				documents: {
					'skills/auto/SKILL.md': markdown({ described: true, paths: true }),
					'skills/bare/SKILL.md': markdown({}),
					'commands/hello.md': DESCRIBED,
				},
				others: ['skills/auto/check.sh'],
			}),
		);

		expect(byAnchor(units, 'members')).toStrictEqual({
			'commands/hello.md': [{ path: 'commands/hello.md', part: 'body' }],
			'skills/auto/SKILL.md': [{ path: 'skills/auto/check.sh', part: 'file' }],
			'skills/bare/SKILL.md': [],
		});
	});

	test('includes each skill and command that an agent preloads', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf({
				documents: {
					'skills/triage.v2/SKILL.md': SKILL,
					'skills/label/SKILL.md': DESCRIBED,
					'commands/hello.md': DESCRIBED,
					'agents/a.md': markdown({
						described: true,
						skills: ['triage-issues', 'probe:label'],
					}),
					'agents/b.md': markdown({ described: true, skills: ['hello', 'triage-v2'] }),
					'commands/git/commit.md': DESCRIBED,
					'agents/c.md': markdown({ described: true, skills: ['commit'] }),
				},
			}),
		);
		const agents = units.filter(({ anchor }) => anchor.startsWith('agents/'));

		expect(byAnchor(agents, 'includes')).toStrictEqual({
			'agents/a.md': ['skills/triage.v2/SKILL.md', 'skills/label/SKILL.md'],
			'agents/b.md': ['commands/hello.md', 'skills/triage.v2/SKILL.md'],
			'agents/c.md': ['commands/git/commit.md'],
		});
	});

	test('runs code for a skill with hooks or for a skill or a command with a live shell command', () => {
		expect.assertions(1);

		const { units, executes } = modelOf(
			pluginOf({
				documents: {
					'skills/hooked/SKILL.md': markdown({ described: true, hooks: true }),
					'skills/shell/SKILL.md': markdown(
						{ described: true },
						'Status: !`git status`\n',
					),
					'skills/quiet/SKILL.md': markdown(
						{ described: true },
						'Escaped: \\!`git status`\n',
					),
					'commands/hook.md': markdown({ described: true, hooks: true }),
					'commands/run.md': markdown({ described: true }, '```!\nnpm test\n```\n'),
					'agents/runner.md': markdown({ described: true }, '!`git status`\n'),
				},
			}),
		);

		expect({ units: byAnchor(units, 'executes'), executes }).toStrictEqual({
			units: {
				'agents/runner.md': false,
				'commands/hook.md': false,
				'commands/run.md': true,
				'skills/hooked/SKILL.md': true,
				'skills/quiet/SKILL.md': false,
				'skills/shell/SKILL.md': true,
			},
			executes: false,
		});
	});

	test.for(['main', 'probe:main'])(
		'keeps the body of the agent that `agent: %s` names surface and leaves its preloads alone',
		agent => {
			expect.assertions(1);

			const { units, executes } = modelOf(
				pluginOf({
					documents: {
						'agents/main.md': markdown({ described: true, skills: ['shell'] }),
						'agents/other.md': DESCRIBED,
						'skills/shell/SKILL.md': markdown({ described: true }, '!`ls`\n'),
					},
					settings: { agent },
					others: ['skills/shell/run.sh'],
				}),
			);

			expect({ units: byAnchor(units, 'members'), executes }).toStrictEqual({
				units: {
					'agents/main.md': [],
					'agents/other.md': [{ path: 'agents/other.md', part: 'body' }],
					'skills/shell/SKILL.md': [
						{ path: 'skills/shell/SKILL.md', part: 'body' },
						{ path: 'skills/shell/run.sh', part: 'file' },
					],
				},
				executes: false,
			});
		},
	);

	test('runs code in every session for a process file or a declaration key new to the model', () => {
		expect.assertions(1);

		const cases = [
			{
				label: 'hooks file',
				executes: true,
				plugin: pluginOf({ others: ['hooks/hooks.json'] }),
			},
			{
				label: 'monitors file',
				executes: true,
				plugin: pluginOf({ others: ['monitors/monitors.json'] }),
			},
			{ label: 'LSP file', executes: true, plugin: pluginOf({ others: ['.lsp.json'] }) },
			{
				label: '`bin/`',
				executes: true,
				plugin: pluginOf({ others: ['bin/lib/helper.sh'] }),
			},
			{
				label: 'manifest hooks',
				executes: true,
				plugin: pluginOf({ manifests: { [MANIFEST]: { hooks: './more.json' } } }),
			},
			{
				label: 'root manifest monitors',
				executes: true,
				plugin: pluginOf({ manifests: { 'plugin.json': { monitors: [] } } }),
			},
			{
				label: 'entry LSP servers',
				executes: true,
				plugin: pluginOf({}, { entry: { name: 'probe', lspServers: {} } }),
			},
			{
				label: 'experimental keys',
				executes: true,
				plugin: pluginOf({ manifests: { [MANIFEST]: { experimental: {} } } }),
			},
			{
				label: 'manifest settings',
				executes: true,
				plugin: pluginOf({ manifests: { [MANIFEST]: { settings: {} } } }),
			},
			{
				label: 'entry commands',
				executes: true,
				plugin: pluginOf({}, { entry: { name: 'probe', commands: ['./extra/go.md'] } }),
			},
			{
				label: 'hooks file in another letter case',
				executes: true,
				plugin: pluginOf({ others: ['Hooks/hooks.json'] }),
			},
			{
				label: 'named manifest',
				executes: false,
				plugin: pluginOf({ manifests: { [MANIFEST]: { name: 'probe' } } }),
			},
			{
				label: 'key new to the model',
				executes: true,
				plugin: pluginOf({ manifests: { [MANIFEST]: { dependencies: ['other'] } } }),
			},
			{
				label: 'modeled keys',
				executes: false,
				plugin: pluginOf(
					{
						manifests: {
							[MANIFEST]: {
								name: 'probe',
								version: '1.0.0',
								author: { name: 'A' },
								outputStyles: './styles/',
								mcpServers: {},
							},
						},
					},
					{
						entry: {
							name: 'probe',
							source: './',
							category: 'dev',
							tags: [],
							strict: true,
						},
					},
				),
			},
			{
				label: '`bin/` elsewhere',
				executes: false,
				plugin: pluginOf({
					documents: { 'skills/a/SKILL.md': SKILL },
					others: ['binaries/tool', 'skills/a/bin/tool'],
				}),
			},
		];

		expect(
			cases.map(({ label, plugin }) => {
				const { executes } = modelOf(plugin);
				return { label, executes };
			}),
		).toStrictEqual(cases.map(({ label, executes }) => ({ label, executes })));
	});

	test('runs code in every session for a skill or a command that Claude Code loads for `paths` and that runs code', () => {
		expect.assertions(1);

		const SHELL = markdown({ described: true }, '!`ls`\n');
		const cases = [
			{
				label: 'skill with `paths`',
				executes: true,
				plugin: pluginOf({
					documents: {
						'skills/auto/SKILL.md': markdown(
							{ described: true, paths: true },
							'!`ls`\n',
						),
					},
				}),
			},
			{
				label: 'command with `paths`',
				executes: true,
				plugin: pluginOf({
					documents: {
						'commands/auto.md': markdown({ described: true, paths: true }, '!`ls`\n'),
					},
				}),
			},
			{
				label: 'Markdown that Claude Code never loads',
				executes: false,
				plugin: pluginOf({
					documents: {
						'SKILL.md': SHELL,
						'README.md': SHELL,
						'skills/x/y/SKILL.md': SHELL,
					},
				}),
			},
			{
				label: 'root `SKILL.md` without `skills/`',
				executes: true,
				plugin: pluginOf({ documents: { 'SKILL.md': SHELL, 'commands/a.md': DESCRIBED } }),
			},
			{
				label: 'invoked skill',
				executes: false,
				plugin: pluginOf({ documents: { 'skills/shell/SKILL.md': SHELL } }),
			},
			{
				label: 'agent or doc with `paths`',
				executes: false,
				plugin: pluginOf({
					documents: {
						'agents/a.md': markdown({ described: true, paths: true }, '!`ls`\n'),
						'skills/s/SKILL.md': SKILL,
						'skills/s/ref.md': markdown({ paths: true }, '!`ls`\n'),
					},
				}),
			},
		];

		expect(
			cases.map(({ label, plugin }) => {
				const { executes } = modelOf(plugin);
				return { label, executes };
			}),
		).toStrictEqual(cases.map(({ label, executes }) => ({ label, executes })));
	});

	test('keeps every path that the Claude manifest or the entry names surface', () => {
		expect.assertions(1);

		const { units } = modelOf(
			pluginOf(
				{
					manifests: {
						[MANIFEST]: {
							outputStyles: './Skills/a/style.md',
							mcpServers: './skills/a/mcp.json',
							themes: ['./agents/theme.md'],
						},
					},
					documents: {
						'skills/a/SKILL.md': SKILL,
						'skills/a/style.md': markdown({}),
						'skills/b/SKILL.md': DESCRIBED,
						'agents/theme.md': DESCRIBED,
						'commands/flows/go.md': DESCRIBED,
						'commands/hello.md': DESCRIBED,
					},
					others: ['skills/a/mcp.json', 'skills/a/run.sh'],
				},
				{ entry: { name: 'probe', source: './skills/b', themes: './commands/flows/' } },
			),
		);

		expect(byAnchor(units, 'members')).toStrictEqual({
			'agents/theme.md': [],
			'commands/flows/go.md': [],
			'commands/hello.md': [{ path: 'commands/hello.md', part: 'body' }],
			'skills/a/SKILL.md': [
				{ path: 'skills/a/SKILL.md', part: 'body' },
				{ path: 'skills/a/run.sh', part: 'file' },
			],
			'skills/a/style.md': [],
			'skills/b/SKILL.md': [{ path: 'skills/b/SKILL.md', part: 'body' }],
		});
	});

	test('drops a name that two units share and runs code when a unit that runs code loses one', () => {
		expect.assertions(1);

		const { units, executes } = modelOf(
			pluginOf({
				documents: {
					'skills/a.b/SKILL.md': markdown({ described: true }, '!`ls`\n'),
					'skills/a-b/SKILL.md': DESCRIBED,
					'agents/a-b.md': DESCRIBED,
				},
			}),
		);

		expect({ units: byAnchor(units, 'names'), executes }).toStrictEqual({
			units: { 'agents/a-b.md': [], 'skills/a-b/SKILL.md': [], 'skills/a.b/SKILL.md': [] },
			executes: true,
		});
	});
});

/** The attributes of a Markdown file for any kind. */
interface Fixture extends Attributes, AgentAttributes {}

/** A Markdown file with the given attributes and body. */
function markdown(attributes: Partial<Fixture>, body = 'Reply with DONE.\n') {
	return { attributes: { ...NONE, ...attributes }, body };
}

/** One field of each unit by its anchor. */
function byAnchor<Key extends keyof Unit>(units: readonly Unit[], key: Key) {
	return Object.fromEntries(units.map(unit => [unit.anchor, unit[key]]));
}

interface Files {
	readonly documents?: Readonly<Record<string, ReturnType<typeof markdown>>>;
	readonly manifests?: Readonly<Record<string, JsonObject>>;
	readonly settings?: Plugin['settings'];
	/** Paths that hold neither a manifest, settings, nor Markdown. */
	readonly others?: readonly string[];
}

interface Options {
	readonly directory?: string;
	readonly entry?: JsonObject;
}

function pluginOf(
	{ documents = {}, manifests = {}, others = [], settings }: Files,
	{ directory = 'probe', entry }: Options = {},
) {
	const paths = [...others, ...Object.keys(manifests), ...Object.keys(documents)];
	if (typeof settings !== 'undefined') paths.push('settings.json');
	const plugin = {
		name: 'probe',
		directory,
		paths: paths.toSorted(compareCodeUnits),
		manifests: new Map(Object.entries(manifests)),
		settings: settings ?? {},
		documents: new Map(
			Object.entries(documents).map(([path, document]) => {
				const { attributes } = document;
				const reader = { prompt: () => document, agent: () => attributes } satisfies Reader;
				return [path, reader];
			}),
		),
	} satisfies Plugin;
	return typeof entry === 'undefined' ? plugin : { ...plugin, entry };
}
