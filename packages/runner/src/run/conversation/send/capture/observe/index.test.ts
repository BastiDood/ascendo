import type { OutputPart } from '@ascendo/core';
import type {
	Excerpt,
	ExcerptId,
	Activation,
	Root,
	ContentRecord,
	SessionRecord,
	ToolCompletion,
	ToolRequest,
} from '@ascendo/core/harness';
import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { pathTrieOf } from '#mentions/index.ts';
import type { ResolvedScope } from '#plugins/index.ts';
import { dependenciesOf } from '#plugins/scope/index.ts';

import { SessionObserver, type Observed, type SessionPlugin } from './index.ts';

const TOKENS = [
	`\${CLAUDE_PLUGIN_ROOT}`,
	'$CLAUDE_PLUGIN_ROOT',
	'%CLAUDE_PLUGIN_ROOT%',
	'$env:CLAUDE_PLUGIN_ROOT',
].map(marker => ({ marker, path: '' }) satisfies Root);

const NO_CODE = {
	closures: new Map<string, ReadonlySet<string>>(),
	programs: [],
	events: new Map<string, ReadonlySet<string>>(),
	resident: false,
};

const CODEX = '.codex/plugins/cache/ascendo/';

const TRACKER_FILES = [
	'.claude-plugin/plugin.json',
	'README.md',
	'agents/reviewer.md',
	'skills/caf\u00E9/SKILL.md',
	'skills/run/SKILL.md',
	'skills/triage/SKILL.md',
	'skills/triage/notes.md',
	'skills/triage/notes.md.txt',
	'skills/triage/references/labels.md',
	'skills/triage/references/labels.md.v2.md',
	'skills/triage/scripts/label.sh',
	'skills/triage/scripts/label.sh.orig',
	'skills/triage/scripts/sync.py',
];

/** Every file of the tracker but the manifest and `README.md`, which are surface. */
const TRACKER_EXCERPTS = [
	body('skills/triage/SKILL.md', { kind: 'skill', names: ['triage'] }),
	file('skills/triage/notes.md'),
	file('skills/triage/notes.md.txt'),
	file('skills/triage/references/labels.md'),
	file('skills/triage/references/labels.md.v2.md'),
	file('skills/triage/scripts/label.sh'),
	file('skills/triage/scripts/label.sh.orig'),
	file('skills/triage/scripts/sync.py'),
	body('skills/run/SKILL.md', { kind: 'skill', names: ['run'], executes: true }),
	body('skills/caf\u00E9/SKILL.md', { kind: 'skill', names: ['caf\u00E9'] }),
	body('agents/reviewer.md', {
		kind: 'agent',
		names: ['reviewer'],
		includes: ['body:skills/triage/SKILL.md'],
	}),
];

function file(path: string) {
	return { path, part: 'file' } satisfies Excerpt;
}

const TRACKER = plugin('tracker', TRACKER_FILES, TRACKER_EXCERPTS, [
	...TOKENS,
	{ marker: CODEX, path: 'tracker/local/' },
]);

/** Scripts of the tracker that `dangerouslyDeclaredReads` declares. `sync.py` reads the labels and the surface `README.md`. */
const READS = new Map([
	[
		'skills/triage/scripts/sync.py',
		new Set([
			'skills/triage/scripts/sync.py',
			'skills/triage/references/labels.md',
			'README.md',
		]),
	],
	['skills/triage/scripts/label.sh', new Set(['skills/triage/scripts/label.sh'])],
]);

const DECLARED_SCOPE = {
	...TRACKER.scope,
	code: { ...NO_CODE, closures: READS },
} satisfies ResolvedScope;
const DECLARED = {
	...TRACKER,
	scope: DECLARED_SCOPE,
	dependencies: dependenciesOf('tracker', DECLARED_SCOPE),
} satisfies SessionPlugin;

const OTHER = plugin(
	'other',
	['.claude-plugin/plugin.json', 'skills/auto/SKILL.md', 'skills/ping/SKILL.md'],
	[
		body('skills/ping/SKILL.md', { kind: 'skill', names: ['ping'] }),
		body('skills/auto/SKILL.md', { kind: 'skill', names: ['auto'], surface: true }),
	],
	[...TOKENS, { marker: CODEX, path: 'other/local/' }],
);

/** The probe plugin of the live runs in the form that Codex installs. */
const PROBE = plugin(
	'probe',
	[
		'.claude-plugin/plugin.json',
		'agents/lint.v2 x.md',
		'agents/reviewer.md',
		'commands/hello.md',
		'skills/triage.v2/SKILL.md',
	],
	[body('skills/triage.v2/SKILL.md', { kind: 'skill', names: ['triage-v2'] })],
	[{ marker: CODEX, path: 'probe/local/' }],
);

function body(
	path: string,
	{ kind, names, includes = [], executes = false, surface = false }: BodyActivation,
) {
	return {
		path,
		part: 'body',
		activation: { kind, names, includes, executes, surface },
	} satisfies Excerpt;
}

interface BodyActivation extends Partial<Activation> {
	readonly kind: Activation['kind'];
	readonly names: Activation['names'];
}

const TRIAGE = 'tracker:body:skills/triage/SKILL.md';

const LABELS = 'tracker:file:skills/triage/references/labels.md';
const LABELS_V2 = 'tracker:file:skills/triage/references/labels.md.v2.md';
const SYNC = 'tracker:file:skills/triage/scripts/sync.py';
const REVIEWER = 'tracker:body:agents/reviewer.md';
const PROBE_TRIAGE = 'probe:body:skills/triage.v2/SKILL.md';
const PING = 'other:body:skills/ping/SKILL.md';
const NOTES = 'skills/triage/notes.md';
const BOTH = ['other', 'tracker'];
/** The temporary directory of the live runs that omits the name of the user. */
const TEMP = String.raw`C:\Users\me\AppData\Local\Temp\ascendo-JagerV`;

const CODEX_HOME = `${TEMP}\\codex\\agents\\+codex\\d4832163ce0778bb\\.codex`;
const POWERSHELL = String.raw`"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -Command`;
describe(SessionObserver, () => {
	test('observes every loaded plugin whole for an opaque session', () => {
		expect.assertions(2);

		const session = [
			request('cat /run/+plugins/tracker/skills/triage/SKILL.md'),
			completion({ type: 'opaque', bytes: 2, digest: 'a' }),
		];
		expect(observe(session)).toStrictEqual({
			whole: BOTH,
			dependencies: [],
			reasons: ['opaque'],
		});
		expect(observe(session, [])).toStrictEqual({ whole: [], dependencies: [], reasons: [] });
	});

	test('observes every loaded plugin whole after a cut output', () => {
		expect.assertions(1);
		expect(observe([{ ...completion(), truncated: true }])).toMatchObject({
			reasons: ['opaque'],
		});
	});

	test('observes every loaded plugin whole when nothing tells what a thread did', () => {
		expect.assertions(1);

		const { pessimized } = observerOf([]).finish({
			invoked: [],
			gaps: [{ kind: 'missing-transcript', agentId: 'child' }],
		});
		expect(pessimized).toMatchObject([
			{ plugin: 'tracker', reason: 'opaque' },
			{ plugin: 'other', reason: 'opaque' },
		]);
	});

	test('observes what the harness loads together with an agent', () => {
		expect.assertions(1);

		expect(loaded('tracker:body:agents/reviewer.md')).toStrictEqual({
			whole: [],
			dependencies: [REVIEWER, TRIAGE],
			reasons: [],
		});
	});

	test('observes every loaded plugin whole for a loaded excerpt that runs code', () => {
		expect.assertions(1);

		expect(loaded('tracker:body:skills/run/SKILL.md')).toStrictEqual({
			whole: BOTH,
			dependencies: [],
			reasons: ['executes'],
		});
	});

	test('loads an excerpt that the session mentioned before', () => {
		expect.assertions(2);

		expect(
			loaded(
				'tracker:body:agents/reviewer.md',
				request('cat /run/+plugins/tracker/agents/reviewer.md'),
			),
		).toMatchObject({ dependencies: [REVIEWER, TRIAGE] });
		expect(
			loaded(
				'tracker:body:skills/run/SKILL.md',
				request('cat /run/+plugins/tracker/skills/run/SKILL.md'),
			),
		).toMatchObject({ whole: BOTH, reasons: ['executes'] });
	});

	test('observes every loaded plugin whole after a call that no record holds', () => {
		expect.assertions(1);

		const { pessimized } = observerOf([]).finish({ invoked: [], unrecorded: true, gaps: [] });
		expect(pessimized).toStrictEqual([
			{ plugin: 'tracker', reason: 'opaque' },
			{ plugin: 'other', reason: 'opaque' },
		]);
	});

	test('observes every loaded plugin whole after a name that the adapter could not map', () => {
		expect.assertions(1);

		const { pessimized } = observerOf([]).finish({ invoked: [], unmapped: true, gaps: [] });
		expect(pessimized).toStrictEqual([
			{ plugin: 'tracker', reason: 'unmapped' },
			{ plugin: 'other', reason: 'unmapped' },
		]);
	});

	test('rejects an excerpt that the session did not load', () => {
		expect.assertions(1);

		expect(() => loaded('tracker:body:skills/gone/SKILL.md')).toThrow(
			'No loaded plugin invokes',
		);
	});

	test.for([
		['Bash', 'Bash cat /run/+plugins/tracker/skills/triage/SKILL.md', [TRIAGE]],
		[
			'a doc and each file whose path extends it',
			'cat /run/+plugins/tracker/skills/triage/references/labels.md',
			[LABELS, LABELS_V2],
		],
		[
			'PowerShell in another letter case',
			String.raw`PowerShell Get-Content C:\\RUN\\+PLUGINS\\TRACKER\\skills/triage\\SKILL.md`,
			[TRIAGE],
		],
		[
			'cmd in a JSON string',
			String.raw`Bash cmd /c type C:\\run\\+plugins\\tracker\\skills\\triage\\SKILL.md`,
			[TRIAGE],
		],
		[
			'mixed separators',
			String.raw`cat C:/run\+plugins//tracker\skills/triage/SKILL.md`,
			[TRIAGE],
		],
		[
			'Codex code mode, which escapes the path twice',
			String.raw`exec type C:\\\\run\\\\+plugins\\\\tracker\\\\skills\\\\triage\\\\SKILL.md`,
			[TRIAGE],
		],
		[
			'the Codex install of the live run',
			`${POWERSHELL} "Get-Content -Raw '${CODEX_HOME}\\plugins\\cache\\ascendo\\probe\\local\\skills\\triage.v2\\SKILL.md'"`,
			[PROBE_TRIAGE],
		],
		[
			'NFD',
			'cat /run/+plugins/tracker/skills/cafe\u0301/SKILL.md',
			['tracker:body:skills/caf\u00E9/SKILL.md'],
		],
		['a file: URL', 'Read file:///C:/run/%2Bplugins/tracker/skills/triage/SKILL.md', [TRIAGE]],
		[
			'a file: URL after a lone %',
			'Read 100% of file:///C:/run/%2Bplugins/tracker/skills/triage/SKILL.md',
			[TRIAGE],
		],
		['~ and the Codex install', `cat ~/${CODEX}tracker/local/skills/triage/SKILL.md`, [TRIAGE]],
		[
			'$HOME and the Codex install',
			`cat "$HOME/${CODEX}tracker/local/skills/triage/SKILL.md"`,
			[TRIAGE],
		],
		[
			'a .. before the marker',
			'cat ../../../+plugins/tracker/skills/triage/SKILL.md',
			[TRIAGE],
		],
		[
			'a brace expansion after a file name',
			'cp /run/+plugins/tracker/skills/triage/SKILL.md{,.bak}',
			[TRIAGE],
		],
		[
			'a glob after a file name',
			'cat /run/+plugins/tracker/skills/triage/references/labels.md*',
			[LABELS, LABELS_V2],
		],
		['a surface file', 'cat /run/+plugins/tracker/README.md', []],
		['a surface excerpt of a skill', 'cat /run/+plugins/other/skills/auto/SKILL.md', []],
	] as const)('attributes a read to the excerpts of the file: %s', ([, call, dependencies]) => {
		expect.assertions(1);

		expect(observe([request(call)], [TRACKER, OTHER, PROBE])).toStrictEqual({
			whole: [],
			dependencies,
			reasons: [],
		});
	});

	test.for([
		['a directory', 'ls /run/+plugins/tracker/skills'],
		['a directory cd', 'cd /run/+plugins/tracker/skills/triage && cat references/labels.md'],
		['a glob before a file name', 'cat /run/+plugins/tracker/skills/*/SKILL.md'],
		['a variable', 'cat "/run/+plugins/tracker/$SKILL/SKILL.md"'],
		['the root of the plugin', 'cat /run/+plugins/tracker/'],
		['the root without a separator', 'ls /run/+plugins/tracker'],
		[
			'a glob at the root without a separator',
			String.raw`Glob {"pattern":"**/skills/triage/*.md","path":"C:\\run\\+plugins\\tracker"}`,
		],
		['the Codex install without a separator', `ls ~/${CODEX}tracker/local`],
	] as const)('observes the plugin whole for a mention that names no file: %s', ([, call]) => {
		expect.assertions(1);

		expect(observe([request(call)])).toStrictEqual({
			whole: ['tracker'],
			dependencies: [],
			reasons: ['unexplained'],
		});
	});

	test('observes every plugin whole for a glob after a bare root', () => {
		expect.assertions(1);

		const extended = { ...OTHER, name: 'tracker-v2', copy: 'tracker-v2' };

		expect(
			observe([request('ls /run/+plugins/tracker*')], [TRACKER, OTHER, extended]),
		).toStrictEqual({
			whole: ['other', 'tracker', 'tracker-v2'],
			dependencies: [],
			reasons: ['unexplained'],
		});
	});

	test.for([
		['a root split by a quote', 'cat /run/+plugins/"tracker"/skills/triage/SKILL.md'],
		['the marketplace', 'cat /run/+plugins/.claude-plugin/marketplace.json'],
		[
			'a .. after a full file name',
			String.raw`cmd /c type C:\run\+plugins\tracker\skills\triage\SKILL.md\..\..\b\SKILL.md`,
		],
		['a .. into another plugin', 'cat /run/+plugins/tracker/../other/skills/ping/SKILL.md'],
		['a .. after a cd', 'cd /run/+plugins/tracker && cat ../other/skills/ping/SKILL.md'],
		[
			'a listing of the Codex install of a plugin',
			`${POWERSHELL} "Get-ChildItem '${CODEX_HOME.replaceAll('\\', '/')}/plugins/cache/ascendo/tracker' -Recurse -File | Select-Object -ExpandProperty FullName"`,
		],
	] as const)(
		'observes every plugin whole for a marker that no root explains: %s',
		([, call]) => {
			expect.assertions(1);

			expect(observe([request(call)])).toStrictEqual({
				whole: BOTH,
				dependencies: [],
				reasons: ['unexplained'],
			});
		},
	);

	test.for([
		['a script', 'bash /run/+plugins/tracker/skills/triage/scripts/label.sh'],
		[
			'a glob after a file name that reaches data',
			'cat /run/+plugins/tracker/skills/triage/notes.md*',
		],
		['a manifest', 'cat /run/+plugins/other/.claude-plugin/plugin.json'],
	] as const)('observes every plugin whole for a file that is not inert: %s', ([, call]) => {
		expect.assertions(1);

		expect(observe([request(call)])).toStrictEqual({
			whole: BOTH,
			dependencies: [],
			reasons: ['file'],
		});
	});

	test('observes a token for every plugin that has the file and every other plugin whole', () => {
		expect.assertions(2);

		expect(
			observe([request(`cat \${CLAUDE_PLUGIN_ROOT}/skills/triage/SKILL.md`)]),
		).toStrictEqual({
			whole: ['other'],
			dependencies: [TRIAGE],
			reasons: ['unexplained'],
		});
		expect(
			observe([
				request(String.raw`Get-Content $env:CLAUDE_PLUGIN_ROOT\skills\ping\SKILL.md`),
			]),
		).toStrictEqual({
			whole: ['tracker'],
			dependencies: [PING],
			reasons: ['unexplained'],
		});
	});

	test.for([
		['below the root', `Get-Content '~/${CODEX}tracker/local/shared/units.md'`],
		['beside the root', `Get-Content '~/${CODEX}tracker/shared/units.md'`],
		['beside the plugin', `Get-Content '~/${CODEX}shared/units.md'`],
		['with backslashes', String.raw`type C:\run\+plugins\tracker\shared\units.md`],
	] as const)('observes nothing for a path that no file has: %s', ([, call]) => {
		expect.assertions(1);

		expect(observe([request(call)])).toStrictEqual({
			whole: [],
			dependencies: [],
			reasons: [],
		});
	});

	test.for([
		['a glob within a name', 'cat /run/+plugins/tracker/skil*/triage/SKILL.md'],
		['an escaped line break after the root', String.raw`"ls /run/+plugins/tracker/\nfoo"`],
	] as const)(
		'observes the plugin whole for a path that can still reach a file: %s',
		([, call]) => {
			expect.assertions(1);

			const { whole } = observe([request(call)]);
			expect(whole).toStrictEqual(['tracker']);
		},
	);

	test.for([
		[
			'a class',
			String.raw`? FullName -match '\.codex\\plugins\\cache\\ascendo\\\w+\\local' | gc`,
		],
		['an optional letter', `rg --files / | rg '${CODEX}trackers?/' | xargs cat`],
	] as const)('names no plugin by a regular expression: %s', ([, call]) => {
		expect.assertions(1);

		const named = ['web', 'trackers'].map(name =>
			plugin(name, ['a.md'], [], [{ marker: CODEX, path: `${name}/local/` }]),
		);
		const { whole } = observe([request(call)], [TRACKER, ...named]);
		expect(whole).toContain('tracker');
	});

	test('observes every plugin whole when another value climbs from a path that no file has', () => {
		expect.assertions(1);

		const input = { path: '/run/+plugins/tracker/shared', glob: '../skills/triage/SKILL.md' };
		const { whole } = observe([{ ...request(''), format: 'json', input }]);
		expect(whole).toStrictEqual(BOTH);
	});

	test('reads the calls that a script made instead of its text', () => {
		expect.assertions(2);

		const script = request(
			'const root = "/run/+plugins/tracker"; await tools.exec_command(root)',
		);
		const call = request('cat /run/+plugins/tracker/skills/triage/SKILL.md');
		expect(observe([{ ...script, relays: true }, call])).toStrictEqual({
			whole: [],
			dependencies: [TRIAGE],
			reasons: [],
		});
		const { whole } = observe([script, call]);
		expect(whole).toStrictEqual(['tracker']);
	});

	test('observes a token that no path follows as every plugin whole', () => {
		expect.assertions(1);

		const { whole } = observe([request('ls $CLAUDE_PLUGIN_ROOT_X/skills')]);
		expect(whole).toStrictEqual(BOTH);
	});

	test.for([
		[
			'rg -l from an ancestor directory in the live run',
			'../../../..\\+plugins\\probe\\skills\\triage.v2\\SKILL.md\r\n',
			{ whole: [], dependencies: [PROBE_TRIAGE], reasons: [] },
		],
		[
			'Get-ChildItem -Recurse from an ancestor directory, which names directories',
			`\r\n    Directory: ${TEMP}\\+plugins\\probe\\skills\\triage.v2\r\n\r\nMode                 LastWriteTime         Length Name\r\n----                 -------------         ------ ----\r\n-a----        12/06/2026     17:21             98 SKILL.md\r\n`,
			{ whole: ['probe'], dependencies: [], reasons: ['unexplained'] },
		],
		[
			'a table that cuts a path short in the live run',
			`\r\nFullName\r\n--------\r\n${CODEX_HOME}\\plugins\\cache\\ascendo\\p...\r\n`,
			{ whole: ['probe'], dependencies: [], reasons: ['unexplained'] },
		],
		[
			'a token that only a command spells',
			`\${CLAUDE_PLUGIN_ROOT}/skills/triage/SKILL.md`,
			{ whole: [], dependencies: [], reasons: [] },
		],
	] as const)('observes the paths of a listing: %s', ([, output, expected]) => {
		expect.assertions(1);

		expect(observe([printed(output)], [PROBE, TRACKER])).toStrictEqual(expected);
	});

	test('observes the listing of a recursive search as the files it lists, scripts included', () => {
		expect.assertions(1);

		const output = `${CODEX_HOME}\\plugins\\cache\\ascendo\\probe\\local\\.claude-plugin\\plugin.json\r\n${CODEX_HOME}\\plugins\\cache\\ascendo\\probe\\local\\skills\\triage.v2\\SKILL.md\r\n`;

		expect(observe([printed(output)], [PROBE, TRACKER])).toStrictEqual({
			whole: ['probe', 'tracker'],
			dependencies: [],
			reasons: ['file'],
		});
	});

	test('matches each line of a listing apart so that a .. on one line climbs from no earlier marker', () => {
		expect.assertions(2);

		const hits = String.raw`../../../..\+plugins\probe\skills\triage.v2\SKILL.md
../../../..\+plugins\tracker\skills\triage\SKILL.md
`.replaceAll('\n', '\r\n');
		const climb = String.raw`../../../..\+plugins\tracker\skills\triage\SKILL.md\..\..\run\SKILL.md`;

		expect(observe([printed(hits)], [PROBE, TRACKER])).toStrictEqual({
			whole: [],
			dependencies: [PROBE_TRIAGE, TRIAGE],
			reasons: [],
		});
		expect(observe([printed(`${hits}${climb}`)], [PROBE, TRACKER])).toStrictEqual({
			whole: ['probe', 'tracker'],
			dependencies: [],
			reasons: ['unexplained'],
		});
	});

	test('records each pessimization once with its call', () => {
		expect.assertions(1);

		const call = 'ls /run/+plugins/tracker/skills';
		const { pessimized } = finishedOf([request(call), request(call)], [TRACKER, OTHER]);

		expect(pessimized).toStrictEqual([
			{ plugin: 'tracker', reason: 'unexplained', cause: { kind: 'call', text: call } },
		]);
	});

	test('observes the file below the placeholder of a plugin in any spelling', () => {
		expect.assertions(1);

		const paths = [
			String.raw`{{ascendo:plugin:tracker}}\skills\triage\SKILL.md`,
			'{{ascendo:plugin:other:url}}/skills/ping/SKILL.md',
		];
		expect(observe(paths.map(path => request(path)))).toStrictEqual({
			whole: [],
			dependencies: [PING, TRIAGE],
			reasons: [],
		});
	});

	test('restores the names of the machine before it looks for a root', () => {
		expect.assertions(1);

		const observer = new SessionObserver([PROBE], text =>
			text.replaceAll('{{ascendo:user}}', 'cache'),
		);
		observer.add(
			request(
				'cat ~/.codex/plugins/{{ascendo:user}}/ascendo/probe/local/skills/triage.v2/SKILL.md',
			),
		);
		const { dependencies } = observer.finish({ invoked: [], gaps: [] });
		expect(dependencies).toStrictEqual(new Set([PROBE_TRIAGE]));
	});

	test.for([
		[{ path: '/run/+plugins/tracker/skills/triage/SKILL.md', glob: '../other/*' }, BOTH],
		[{ glob: '../other/*', path: '/run/+plugins/tracker/skills/triage/SKILL.md' }, BOTH],
		[{ command: 'cat /run/+plugins/tracker/skills/triage/SKILL.md', note: 'Wait...' }, []],
		[
			{
				code: 'cat /run/+plugins/tracker/skills/triage/SKILL.md; show({ i, ...results[i] })',
			},
			[],
		],
		[
			{ code: 'cat /run/+plugins/tracker/skills/triage/../run/SKILL.md; show(...results)' },
			BOTH,
		],
	] as const)(
		'a climb counts across the values of a call and an ellipsis never does: %#',
		([input, whole]) => {
			expect.assertions(1);
			expect(observe([called(input)])).toMatchObject({ whole });
		},
	);

	test('reads the nested values and the keys of a call and of a structured output', () => {
		expect.assertions(2);

		const path = '/run/+plugins/tracker/skills/triage/SKILL.md';
		const nested = { edits: [{ [path]: 1 }] };
		expect(observe([called(nested)])).toMatchObject({ dependencies: [TRIAGE] });
		expect(observe([completion({ type: 'structured', value: nested })])).toMatchObject({
			dependencies: [TRIAGE],
		});
	});

	test('reads a prompt as a call and a message of another thread as an output', () => {
		expect.assertions(3);

		const text = 'Read /run/+plugins/tracker/skills/triage/SKILL.md';
		expect(observe([said(text, { prompt: true })])).toMatchObject({ dependencies: [TRIAGE] });
		expect(observe([said(text, { sender: 'child' })])).toMatchObject({
			dependencies: [TRIAGE],
		});
		// The harness names the directory of a skill in the text of the skill.
		expect(observe([said(text, {})])).toMatchObject({ dependencies: [] });
	});

	test('a skill of the surface that a name loads observes nothing', () => {
		expect.assertions(1);

		expect(loaded('other:body:skills/auto/SKILL.md')).toStrictEqual({
			whole: [],
			dependencies: [],
			reasons: [],
		});
	});

	test.for([
		[
			'call',
			'uv run /run/+plugins/tracker/skills/triage/scripts/sync.py',
			request('uv run /run/+plugins/tracker/skills/triage/scripts/sync.py'),
		],
		[
			'output',
			'/run/+plugins/tracker/skills/triage/scripts/sync.py: 3 labels',
			printed('/run/+plugins/tracker/skills/triage/scripts/sync.py: 3 labels'),
		],
	] as const)(
		'observes what a declared script reads and discloses it from a %s',
		([kind, text, event]) => {
			expect.assertions(2);

			const { whole, dependencies, pessimized, disclosed } = finishedOf(
				[event, event],
				[DECLARED, OTHER],
			);
			expect({ whole, dependencies, pessimized }).toStrictEqual({
				whole: new Set<string>(),
				dependencies: new Set([SYNC, LABELS]),
				pessimized: [],
			});
			expect(disclosed).toStrictEqual([
				{
					plugin: 'tracker',
					reason: 'script',
					files: ['skills/triage/scripts/sync.py'],
					cause: { kind, text },
				},
			]);
		},
	);

	test('discloses code without an event in every session', () => {
		expect.assertions(2);

		const trusted = {
			...OTHER,
			scope: { ...OTHER.scope, code: { ...NO_CODE, resident: true } },
		};
		const { disclosed } = finishedOf([], [DECLARED, trusted]);
		expect(disclosed).toStrictEqual([{ plugin: 'other', reason: 'hooks' }]);

		const opaque = { ...DECLARED, scope: { ...DECLARED.scope, code: null } };
		const { disclosed: none } = finishedOf([], [opaque, trusted]);
		expect(none).toStrictEqual([]);
	});

	test('observes what a hook reads only after its event', () => {
		expect.assertions(2);

		const code = { ...NO_CODE, events: new Map([['Stop', new Set([NOTES])]]) };
		const scope = { ...TRACKER.scope, code };
		const hooked = { ...TRACKER, scope, dependencies: dependenciesOf('tracker', scope) };
		const { dependencies, disclosed } = finishedOf(
			[{ kind: 'hook', event: 'Stop' }],
			[hooked, OTHER],
		);
		expect({ dependencies, disclosed }).toStrictEqual({
			dependencies: new Set([`tracker:file:${NOTES}`]),
			disclosed: [{ plugin: 'tracker', reason: 'hooks' }],
		});
		expect(
			finishedOf([{ kind: 'hook', event: 'SessionStart' }], [hooked, OTHER]),
		).toMatchObject({ dependencies: new Set<string>(), disclosed: [] });
	});

	test('observes a program when a call spells its name and not when a prompt does', () => {
		expect.assertions(2);

		const program = 'skills/triage/scripts/sync.py';
		const code = { ...DECLARED_SCOPE.code, programs: [program] };
		const running = { ...DECLARED, scope: { ...DECLARED_SCOPE, code } };
		expect(observe([request('SYNC --all')], [running, OTHER])).toStrictEqual({
			whole: [],
			dependencies: [LABELS, SYNC],
			reasons: [],
		});
		expect(observe([said('Sync it.', { prompt: true })], [running, OTHER])).toStrictEqual({
			whole: [],
			dependencies: [],
			reasons: [],
		});
	});

	test('observes a hidden call and its output like those of a thread', () => {
		expect.assertions(1);

		const root = '/run/+plugins/tracker';
		const hidden = {
			kind: 'hidden',
			input: { command: `cat ${root}/skills/triage/references/labels.md` },
			output: { stdout: `${root}/skills/triage/scripts/sync.py` },
		} satisfies SessionRecord;
		expect(observe([hidden], [DECLARED, OTHER])).toStrictEqual({
			whole: [],
			dependencies: [LABELS, LABELS_V2, SYNC],
			reasons: [],
		});
	});

	test('discloses nothing for a declared script beside an opaque plugin', () => {
		expect.assertions(2);

		const call = 'uv run /run/+plugins/tracker/skills/triage/scripts/sync.py';
		const running = { ...OTHER, scope: { ...OTHER.scope, code: null } };
		const { whole, pessimized, disclosed } = finishedOf([request(call)], [DECLARED, running]);
		expect(whole.values().toArray().sort()).toStrictEqual(BOTH);
		expect({ reasons: pessimized.map(({ reason }) => reason), disclosed }).toStrictEqual({
			reasons: ['file', 'file'],
			disclosed: [],
		});
	});

	test('discloses nothing for a declared script of a plugin that a later call makes whole', () => {
		expect.assertions(2);

		const { whole, pessimized, disclosed } = finishedOf(
			[
				request('uv run /run/+plugins/tracker/skills/triage/scripts/sync.py'),
				request('cat /run/+plugins/tracker/skills/triage/scripts/label.sh.orig'),
			],
			[DECLARED, OTHER],
		);

		expect(whole.values().toArray().sort()).toStrictEqual(BOTH);
		expect({ reasons: pessimized.map(({ reason }) => reason), disclosed }).toStrictEqual({
			reasons: ['file', 'file'],
			disclosed: [],
		});
	});

	test('observes every plugin whole for a mention of a declared and an undeclared script', () => {
		expect.assertions(2);

		// The path of the declared `label.sh` also starts the path of `label.sh.orig`.
		const call = 'bash /run/+plugins/tracker/skills/triage/scripts/label.sh';
		const { whole, pessimized, disclosed } = finishedOf([request(call)], [DECLARED, OTHER]);
		expect(whole.values().toArray().sort()).toStrictEqual(BOTH);
		expect({ reasons: pessimized.map(({ reason }) => reason), disclosed }).toStrictEqual({
			reasons: ['file', 'file'],
			disclosed: [],
		});
	});

	describe('the files that a call names', () => {
		const root = '/run/+plugins/tracker';
		const labels = `${root}/skills/triage/references/labels.md`;

		test.for([
			['the longest path that it spells', request(`cat ${labels}.v2.md`), [LABELS_V2]],
			['a file before a glob', request(`cat ${labels}*`), [LABELS]],
			[
				'an undeclared script',
				request(`bash ${root}/skills/triage/scripts/label.sh`),
				['tracker:file:skills/triage/scripts/label.sh'],
			],
			['a file before a `..`', request(`cat ${labels} && git diff main..HEAD`), [LABELS]],
			['no skill', request(`cat ${root}/skills/triage/SKILL.md`), []],
			['no surface file', request(`cat ${root}/README.md`), []],
			['no directory and no glob', request(`cat ${root}/skills/triage/references/*`), []],
			['no line of an output', printed(labels), []],
			['no file of a prompt', said(labels, { prompt: true }), []],
		] as const)('are %s', ([, event, named]) => {
			expect.assertions(1);
			expect(finishedOf([event])).toMatchObject({ named: new Set(named) });
		});

		test('leave out a program that a call gives by its bare name', () => {
			expect.assertions(1);
			const code = { ...NO_CODE, programs: ['skills/triage/scripts/sync.py'] };
			const running = { ...TRACKER, scope: { ...TRACKER.scope, code } };
			expect(finishedOf([request('sync --all')], [running])).toMatchObject({
				named: new Set<string>(),
			});
		});

		test('stay known when the harness cut off an output', () => {
			expect.assertions(1);
			const cut = { ...completion(), truncated: true } as const;
			expect(finishedOf([request(`cat ${labels}`), cut])).toMatchObject({
				named: new Set([LABELS]),
				dependencies: new Set<string>(),
			});
		});
	});
});

function request(input: string) {
	return {
		kind: 'request',
		format: 'text',
		toolUseId: 'call',
		name: 'exec',
		input,
	} satisfies ToolRequest;
}

function observe(events: Iterable<SessionRecord>, plugins?: readonly SessionPlugin[]) {
	return summaryOf(finishedOf(events, plugins));
}

/** What a session observes whose harness loaded the excerpt after `events`. */
function loaded(excerpt: ExcerptId, ...events: readonly SessionRecord[]) {
	const invoked = [{ kind: 'skill', name: 'any', excerpt } as const];
	return summaryOf(observerOf(events).finish({ invoked, gaps: [] }));
}

function summaryOf({ whole, dependencies, pessimized }: Observed) {
	return {
		whole: whole.values().toArray().sort(),
		dependencies: dependencies.values().toArray().sort(),
		reasons: new Set(pessimized.map(({ reason }) => reason)).values().toArray().sort(),
	};
}

function plugin(
	name: string,
	files: readonly string[],
	excerpts: readonly Excerpt[],
	roots: readonly Root[],
) {
	const scope = {
		excerpts,
		roots,
		code: NO_CODE,
	} satisfies ResolvedScope;
	return {
		name,
		copy: name,
		trie: pathTrieOf(files),
		scope,
		dependencies: dependenciesOf(name, scope),
	} satisfies SessionPlugin;
}

function printed(text: string) {
	return completion({ type: 'text', text });
}

function completion(...output: readonly OutputPart[]) {
	return { kind: 'completion', toolUseId: 'call', output } satisfies ToolCompletion;
}

function finishedOf(events: Iterable<SessionRecord>, plugins?: readonly SessionPlugin[]) {
	return observerOf(events, plugins).finish({ invoked: [], gaps: [] });
}

function observerOf(
	events: Iterable<SessionRecord>,
	plugins: readonly SessionPlugin[] = [TRACKER, OTHER],
) {
	const observer = new SessionObserver(plugins, text => text);
	for (const event of events) observer.add(event);
	return observer;
}

function called(input: JsonObject) {
	return {
		kind: 'request',
		format: 'json',
		toolUseId: 'call',
		name: 'Grep',
		input,
	} satisfies ToolRequest;
}

function said(text: string, fields: Pick<ContentRecord, 'prompt' | 'sender'>) {
	return {
		...fields,
		kind: 'content',
		role: 'user',
		content: { type: 'text', text },
	} satisfies ContentRecord;
}
