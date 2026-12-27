import type { Activation, Excerpt, StartCommand } from '@ascendo/core/harness';
import type { UnknownRecord } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { AgentAttributes, Attributes } from './front.ts';
import { scopeOf, type Plugin, type Reader } from './scope.ts';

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

describe(scopeOf, () => {
	test('rejects a plugin that Claude Code would name by another directory', () => {
		expect.assertions(1);

		expect(() => scopeOf(pluginOf({}, { directory: 'other' }))).toThrow(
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
			scopeOf(pluginOf({ manifests: { [MANIFEST]: {} } }, { directory: 'other' })),
		).not.toThrow();
		expect(() =>
			scopeOf(pluginOf({}, { directory: 'other', entry: { name: 'probe' } })),
		).not.toThrow();
		expect(() => scopeOf(pluginOf({}))).not.toThrow();
	});

	test('names a skill by its sanitized directory and by the name of its front matter', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({
				documents: {
					'skills/triage.v2/SKILL.md': SKILL,
					'skills/review/SKILL.md': markdown({ name: 'probe:review', described: true }),
				},
			}),
		);

		expect(activationsOf(excerpts, 'names')).toStrictEqual({
			'skills/review/SKILL.md': ['review'],
			'skills/triage.v2/SKILL.md': ['triage-v2', 'triage-issues'],
		});
	});

	test('names the one skill of `skills/SKILL.md` by its front matter and no skill below it', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({
				documents: {
					'skills/SKILL.md': markdown({ name: 'probe:Root Skill', described: true }),
					'skills/inner/SKILL.md': SKILL,
				},
			}),
		);

		expect(activationsOf(excerpts, 'names')).toStrictEqual({
			'skills/SKILL.md': ['Root-Skill', 'Root Skill'],
		});
	});

	test('names an agent by its front matter or its stem below its namespace', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({
				documents: {
					'agents/reviewer.md': markdown({ name: 'code-reviewer', described: true }),
					'agents/lint.v2 x.md': DESCRIBED,
					'agents/team/helper.md': DESCRIBED,
				},
			}),
		);

		expect(activationsOf(excerpts, 'names')).toStrictEqual({
			'agents/lint.v2 x.md': ['lint.v2 x'],
			'agents/reviewer.md': ['code-reviewer'],
			'agents/team/helper.md': ['team:helper'],
		});
	});

	test('names a command by its stem below its namespace and a skill below `commands/` by its directory', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({
				documents: {
					'commands/hello.md': DESCRIBED,
					'commands/git/commit.md': markdown({ name: 'ci', described: true }),
					'commands/git/release.v1/SKILL.md': DESCRIBED,
				},
			}),
		);

		expect(activationsOf(excerpts, 'names')).toStrictEqual({
			'commands/git/commit.md': ['git:commit', 'git:ci'],
			'commands/git/release.v1/SKILL.md': ['git:release.v1'],
			'commands/hello.md': ['hello'],
		});
	});

	test('splits each skill and command into its body and keeps every other file whole', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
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

		expect(partsOf(excerpts)).toStrictEqual({
			'README.md': 'file',
			'commands/greet/NOTES.MD': 'file',
			'commands/greet/SKILL.md': 'body',
			'commands/greet/inner/SKILL.MD': 'file',
			'commands/greet/notes.md': 'file',
			'skills/loose/deep/SKILL.md': 'file',
			'skills/triage/SKILL.md': 'body',
			'skills/triage/deep/SKILL.md': 'file',
			'skills/triage/deep/tool.py': 'file',
			'skills/triage/labels.json': 'file',
			'skills/triage/references/labels.md': 'file',
			'skills/triage/scripts/run.sh': 'file',
		});
	});

	test('keeps every file that Claude Code loads on its own surface', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({
				documents: {
					'SKILL.md': DESCRIBED,
					'output-styles/terse.md': markdown({}),
					'README.md': markdown({}),
				},
				others: [
					'.mcp.json',
					'themes/dark.json',
					'workflows/ship.yaml',
					'scripts/render.py',
				],
				settings: {},
			}),
		);

		expect(partsOf(excerpts)).toStrictEqual({
			'README.md': 'file',
			'scripts/render.py': 'file',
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
			label: 'preload of no skill',
			path: 'agents/a.md',
			problem: 'preload',
			files: {
				documents: {
					'agents/a.md': markdown({ described: true, skills: ['elsewhere'] }),
				},
			},
		},
		{
			label: 'preload of two skills',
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
			label: 'preload of a skill without a description',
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
			label: 'preload of a skill that the model cannot invoke',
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
		{
			label: 'a name that two skills carry',
			path: 'skills/a-b/SKILL.md',
			problem: 'name',
			files: {
				documents: { 'skills/a.b/SKILL.md': DESCRIBED, 'skills/a-b/SKILL.md': DESCRIBED },
			},
		},
	];

	test.for(REJECTED)(
		'rejects a file that Claude Code reads otherwise than written: $label',
		({ path, problem, files }) => {
			expect.assertions(1);

			expect(() => scopeOf(pluginOf(files))).toThrow(
				expect.objectContaining({ name: 'PluginFileError', path, problem }),
			);
		},
	);

	test('reads no front matter of a doc or of Markdown that Claude Code never loads', () => {
		expect.assertions(1);

		const plugin = pluginOf({ documents: { 'skills/a/SKILL.md': SKILL } });
		const unread = ['skills/a/notes.md', 'README.md', 'SKILL.md', 'skills/x/y/SKILL.md'];

		expect(() =>
			scopeOf({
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

	test('keeps the body of a skill surface when Claude Code loads it for `paths` or describes it by its body', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({
				documents: {
					'skills/auto/SKILL.md': markdown({ described: true, paths: true }),
					'skills/bare/SKILL.md': markdown({}),
					'commands/hello.md': DESCRIBED,
				},
				others: ['skills/auto/check.sh'],
			}),
		);

		expect(partsOf(excerpts)).toStrictEqual({
			'commands/hello.md': 'body',
			'skills/auto/SKILL.md': 'surface body',
			'skills/auto/check.sh': 'file',
			'skills/bare/SKILL.md': 'surface body',
		});
	});

	test('includes each skill and command that an agent preloads', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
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
		const agents = excerpts.filter(({ path }) => path.startsWith('agents/'));

		expect(activationsOf(agents, 'includes')).toStrictEqual({
			'agents/a.md': ['body:skills/triage.v2/SKILL.md', 'body:skills/label/SKILL.md'],
			'agents/b.md': ['body:commands/hello.md', 'body:skills/triage.v2/SKILL.md'],
			'agents/c.md': ['body:commands/git/commit.md'],
		});
	});

	test('runs unseen code only for a skill with hooks', () => {
		expect.assertions(1);

		const { excerpts, startup } = scopeOf(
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

		expect({ excerpts: activationsOf(excerpts, 'executes'), startup }).toStrictEqual({
			excerpts: {
				'agents/runner.md': false,
				'commands/hook.md': false,
				'commands/run.md': false,
				'skills/hooked/SKILL.md': true,
				'skills/quiet/SKILL.md': false,
				'skills/shell/SKILL.md': false,
			},
			startup: NOTHING,
		});
	});

	test.for(['main', 'probe:main'])(
		'keeps the body of the agent that `agent: %s` names surface and leaves its preloads alone',
		agent => {
			expect.assertions(1);

			const { excerpts, startup } = scopeOf(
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

			expect({ excerpts: partsOf(excerpts), startup }).toStrictEqual({
				excerpts: {
					'agents/main.md': 'surface body',
					'agents/other.md': 'body',
					'skills/shell/SKILL.md': 'body',
					'skills/shell/run.sh': 'file',
				},
				startup: NOTHING,
			});
		},
	);

	test('lists the code that can start without a call', () => {
		expect.assertions(1);

		const cases = [
			{
				label: 'hidden hook',
				startup: startupOf({ texts: null }),
				plugin: pluginOf({}, { hooks: [{ texts: null }] }),
			},
			{
				label: 'monitors file',
				startup: NOTHING,
				plugin: pluginOf({ others: ['monitors/monitors.json'] }),
			},
			{
				label: 'LSP file',
				startup: startupOf({ source: '.lsp.json', texts: null }),
				plugin: pluginOf({ others: ['.lsp.json'] }),
			},
			{
				label: '`bin/`',
				startup: { commands: [], programs: ['bin/orders'] },
				plugin: pluginOf({ others: ['bin/lib/helper.sh', 'bin/orders'] }),
			},
			{
				label: 'hook command',
				startup: startupOf({ texts: ['check'] }),
				plugin: pluginOf({}, { hooks: [{ texts: ['check'] }] }),
			},
			{
				label: 'root manifest monitors',
				startup: NOTHING,
				plugin: pluginOf({ manifests: { 'plugin.json': { monitors: [] } } }),
			},
			{
				label: 'entry LSP servers',
				startup: startupOf({ texts: null }),
				plugin: pluginOf({}, { entry: { name: 'probe', lspServers: {} } }),
			},
			{
				label: 'manifest settings',
				startup: startupOf({ source: MANIFEST, texts: null }),
				plugin: pluginOf({ manifests: { [MANIFEST]: { settings: {} } } }),
			},
			{
				label: 'entry commands',
				startup: NOTHING,
				plugin: pluginOf({}, { entry: { name: 'probe', commands: ['./extra/go.md'] } }),
			},
			{
				label: 'named manifest',
				startup: NOTHING,
				plugin: pluginOf({ manifests: { [MANIFEST]: { name: 'probe' } } }),
			},
			{
				label: 'unknown key',
				startup: NOTHING,
				plugin: pluginOf({ manifests: { [MANIFEST]: { catalog: {} } } }),
			},
			{
				label: 'keys that start nothing',
				startup: NOTHING,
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
				startup: NOTHING,
				plugin: pluginOf({
					documents: { 'skills/a/SKILL.md': SKILL },
					others: ['binaries/tool', 'skills/a/bin/tool'],
				}),
			},
		];

		expect(
			cases.map(({ label, plugin }) => {
				const { startup } = scopeOf(plugin);
				return { label, startup };
			}),
		).toStrictEqual(cases.map(({ label, startup }) => ({ label, startup })));
	});

	test('lists a skill or a command that Claude Code loads for `paths` and that runs code', () => {
		expect.assertions(1);

		const SHELL = markdown({ described: true }, '!`ls`\n');
		const cases = [
			{
				label: 'skill with `paths`',
				startup: startupOf({ source: 'skills/auto/SKILL.md', texts: null }),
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
				startup: startupOf({ source: 'commands/auto.md', texts: null }),
				plugin: pluginOf({
					documents: {
						'commands/auto.md': markdown({ described: true, paths: true }, '!`ls`\n'),
					},
				}),
			},
			{
				label: 'Markdown that Claude Code never loads',
				startup: NOTHING,
				plugin: pluginOf({
					documents: {
						'SKILL.md': SHELL,
						'README.md': SHELL,
						'skills/x/y/SKILL.md': SHELL,
					},
				}),
			},
			{
				label: 'shell command of the root `SKILL.md`',
				startup: NOTHING,
				plugin: pluginOf({ documents: { 'SKILL.md': SHELL, 'commands/a.md': DESCRIBED } }),
			},
			{
				label: 'hooks of the root `SKILL.md`',
				startup: startupOf({ source: 'SKILL.md', texts: null }),
				plugin: pluginOf({
					documents: { 'SKILL.md': markdown({ described: true, hooks: true }) },
				}),
			},
			{
				label: 'invoked skill',
				startup: NOTHING,
				plugin: pluginOf({ documents: { 'skills/shell/SKILL.md': SHELL } }),
			},
			{
				label: 'agent or doc with `paths`',
				startup: NOTHING,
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
				const { startup } = scopeOf(plugin);
				return { label, startup };
			}),
		).toStrictEqual(cases.map(({ label, startup }) => ({ label, startup })));
	});

	test('lists the skills of a plugin with programs', () => {
		expect.assertions(1);

		const { excerpts, startup } = scopeOf(
			pluginOf({
				documents: { 'skills/a/SKILL.md': DESCRIBED },
				others: ['bin/tool'],
			}),
		);
		expect({ excerpts: partsOf(excerpts), startup }).toStrictEqual({
			excerpts: { 'bin/tool': 'file', 'skills/a/SKILL.md': 'body' },
			startup: { commands: [], programs: ['bin/tool'] },
		});
	});

	test('keeps every path that the Claude manifest or the entry names surface', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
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

		expect(partsOf(excerpts)).toStrictEqual({
			'agents/theme.md': 'surface body',
			'commands/flows/go.md': 'surface body',
			'commands/hello.md': 'body',
			'skills/a/SKILL.md': 'body',
			'skills/a/run.sh': 'file',
			'skills/b/SKILL.md': 'body',
		});
	});

	test.for([['./skills/'], [['./skills/a', './skills/b']]] as const)(
		'the files of a skill stay on demand when `skills` only repeats the scan: %o',
		([skills]) => {
			expect.assertions(1);
			const { excerpts } = scopeOf(
				pluginOf({
					manifests: { [MANIFEST]: { skills } },
					documents: { 'skills/a/SKILL.md': DESCRIBED, 'skills/b/SKILL.md': DESCRIBED },
					others: ['skills/a/run.sh'],
				}),
			);
			expect(partsOf(excerpts)).toHaveProperty(['skills/a/run.sh'], 'file');
		},
	);

	test.for([
		[{ commands: './commands/' }, 'commands/a.md', { 'commands/a.md': 'body' }],
		[{ commands: ['./commands/a.md'] }, 'commands/a.md', { 'commands/a.md': 'body' }],
		[{ agents: ['./agents/b.md'] }, 'agents/b.md', { 'agents/b.md': 'body' }],
		// Claude Code gives the command another name. It stays surface.
		[{ commands: './commands/git' }, 'commands/git/push.md', {}],
	] as const)('%o keeps `%s` as %o', ([keys, path, parts]) => {
		expect.assertions(1);
		const { excerpts } = scopeOf(
			pluginOf({ manifests: { [MANIFEST]: keys }, documents: { [path]: DESCRIBED } }),
		);
		expect(partsOf(excerpts)).toStrictEqual(parts);
	});

	test('a skill that `skills` names stays surface when a nested one could load with it', () => {
		expect.assertions(1);
		const { excerpts } = scopeOf(
			pluginOf({
				manifests: { [MANIFEST]: { skills: './skills/a' } },
				documents: { 'skills/a/SKILL.md': DESCRIBED, 'skills/a/x/SKILL.md': DESCRIBED },
				others: ['skills/a/run.sh'],
			}),
		);
		expect(partsOf(excerpts)).toStrictEqual({ 'skills/a/SKILL.md': 'surface body' });
	});

	test('keeps the whole plugin surface when `skills` names the root', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({
				manifests: { [MANIFEST]: { skills: '.' } },
				documents: { 'triage/SKILL.md': DESCRIBED },
			}),
		);
		expect(excerpts).toStrictEqual([]);
	});

	test.for([
		['the directory', './commands/', ['dir', 'a', 'git:push']],
		['a file', ['./commands/a.md'], ['a']],
		['a skill', ['./commands/dir'], ['dir']],
		['a nested file under a shorter name', ['./commands/git/push.md'], []],
		['a nested directory under shorter names', './commands/git', []],
		['a file elsewhere', './extra/x.md', []],
		['a map of names', { zed: { source: './commands/a.md' } }, []],
		['nothing', [], []],
	] as const)(
		'lists only the commands that a `commands` key loads: %s',
		([, commands, names]) => {
			expect.assertions(1);

			const { excerpts } = scopeOf(
				pluginOf({
					manifests: { [MANIFEST]: { commands } },
					documents: {
						'commands/a.md': DESCRIBED,
						'commands/dir/SKILL.md': DESCRIBED,
						'commands/git/push.md': DESCRIBED,
						'extra/x.md': DESCRIBED,
					},
				}),
			);
			expect(Object.values(activationsOf(excerpts, 'names')).flat()).toStrictEqual(names);
		},
	);

	test('lists every default agent beside the `agents` of a marketplace entry', () => {
		expect.assertions(2);

		const documents = { 'agents/r.md': DESCRIBED, 'agents/s.md': DESCRIBED };
		const agents = ['./agents/r.md'];
		const { excerpts: added } = scopeOf(
			pluginOf({ documents }, { entry: { name: 'probe', agents } }),
		);
		expect(Object.keys(activationsOf(added, 'names'))).toHaveLength(2);

		const { excerpts: replaced } = scopeOf(
			pluginOf({ documents, manifests: { [MANIFEST]: { agents } } }),
		);
		expect(activationsOf(replaced, 'names')).toStrictEqual({ 'agents/r.md': ['r'] });
	});

	test('lets a skill and an agent carry one name', () => {
		expect.assertions(1);

		const { excerpts } = scopeOf(
			pluginOf({ documents: { 'skills/a/SKILL.md': DESCRIBED, 'agents/a.md': DESCRIBED } }),
		);

		expect(activationsOf(excerpts, 'names')).toStrictEqual({
			'agents/a.md': ['a'],
			'skills/a/SKILL.md': ['a'],
		});
	});
});

/** The attributes of a Markdown file for any kind. */
interface Fixture extends Attributes, AgentAttributes {}

type MarkdownFixture = ReturnType<typeof markdown>;

/** A Markdown file with the given attributes and body. */
function markdown(attributes: Partial<Fixture>, body = 'Reply with DONE.\n') {
	return { attributes: { ...NONE, ...attributes }, body };
}

/** The part of each excerpt by its path, marked when it is surface. */
function partsOf(excerpts: readonly Excerpt[]) {
	return Object.fromEntries(
		excerpts
			.values()
			.map(({ path, part, activation }) => [
				path,
				activation?.surface === true ? `surface ${part}` : part,
			]),
	);
}

/** One field of the activation of each excerpt that has one by its path. */
function activationsOf<Key extends keyof Activation>(excerpts: readonly Excerpt[], key: Key) {
	return Object.fromEntries(
		excerpts.reduce<[string, Activation[Key]][]>((entries, { path, activation }) => {
			if (typeof activation !== 'undefined') entries.push([path, activation[key]]);
			return entries;
		}, []),
	);
}

interface Files {
	readonly documents?: Readonly<Record<string, MarkdownFixture>>;
	readonly manifests?: Readonly<Record<string, UnknownRecord>>;
	readonly settings?: Plugin['settings'];
	/** Paths that hold neither a manifest, settings, nor Markdown. */
	readonly others?: readonly string[];
}

const NOTHING = { commands: [], programs: [] };

function startupOf(...commands: readonly StartCommand[]) {
	return { commands, programs: [] };
}

interface Options {
	readonly hooks?: readonly StartCommand[];
	readonly directory?: string;
	readonly entry?: UnknownRecord;
}

function pluginOf(
	{ documents = {}, manifests = {}, others = [], settings = {} }: Files,
	{ directory = 'probe', entry, hooks = [] }: Options = {},
) {
	const paths = [...others, ...Object.keys(manifests), ...Object.keys(documents)];
	const { length } = Object.keys(settings);
	if (length > 0) paths.push('settings.json');

	const plugin = {
		name: 'probe',
		directory,
		paths: paths.toSorted(),
		manifests: new Map(Object.entries(manifests)),
		hooks,
		settings,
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
