import type { Excerpt, Activation, PluginScope, Root, SessionReads } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import { excerptIndexOf, observeSession, type SessionPlugin } from './index.ts';
import { pathTrieOf } from './mention.ts';

const TOKENS = [
	`\${CLAUDE_PLUGIN_ROOT}`,
	'$CLAUDE_PLUGIN_ROOT',
	'%CLAUDE_PLUGIN_ROOT%',
	'$env:CLAUDE_PLUGIN_ROOT',
].map(marker => ({ marker, path: '' }) satisfies Root);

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

const DECLARED = {
	...TRACKER,
	index: excerptIndexOf('tracker', TRACKER.scope, READS),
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

function plugin(
	name: string,
	files: readonly string[],
	excerpts: readonly Excerpt[],
	roots: readonly Root[],
) {
	const scope = { excerpts, executes: false, roots } satisfies PluginScope;
	return {
		name,
		copy: name,
		trie: pathTrieOf(files),
		scope,
		index: excerptIndexOf(name, scope, new Map<string, ReadonlySet<string>>()),
	} satisfies SessionPlugin;
}

interface BodyActivation extends Partial<Activation> {
	readonly kind: Activation['kind'];
	readonly names: Activation['names'];
}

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

function file(path: string) {
	return { path, part: 'file' } satisfies Excerpt;
}

const TRIAGE = 'tracker:body:skills/triage/SKILL.md';
const LABELS = 'tracker:file:skills/triage/references/labels.md';
const LABELS_V2 = 'tracker:file:skills/triage/references/labels.md.v2.md';
const SYNC = 'tracker:file:skills/triage/scripts/sync.py';
const PROBE_TRIAGE = 'probe:body:skills/triage.v2/SKILL.md';
const BOTH = ['other', 'tracker'];

/** The temporary directory of the live runs that omits the name of the user. */
const TEMP = String.raw`C:\Users\me\AppData\Local\Temp\ascendo-JagerV`;
const CODEX_HOME = `${TEMP}\\codex\\agents\\+codex\\d4832163ce0778bb\\.codex`;
const POWERSHELL = String.raw`"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -Command`;

describe(observeSession, () => {
	test('observes every loaded plugin whole for an opaque session', () => {
		expect.assertions(2);

		expect(
			observe({ opaque: true, calls: ['cat /run/+plugins/tracker/skills/triage/SKILL.md'] }),
		).toStrictEqual({
			whole: BOTH,
			excerpts: [],
			reasons: ['opaque'],
		});
		expect(observe({ opaque: true }, [])).toStrictEqual({
			whole: [],
			excerpts: [],
			reasons: [],
		});
	});

	test('closes the excerpts that the harness loaded over their includes', () => {
		expect.assertions(1);

		expect(observe({ excerpts: ['tracker:body:agents/reviewer.md'] })).toStrictEqual({
			whole: [],
			excerpts: ['tracker:body:agents/reviewer.md', TRIAGE],
			reasons: [],
		});
	});

	test('observes every loaded plugin whole for a loaded excerpt that runs code', () => {
		expect.assertions(1);

		expect(observe({ excerpts: ['tracker:body:skills/run/SKILL.md'] })).toStrictEqual({
			whole: BOTH,
			excerpts: [],
			reasons: ['executes'],
		});
	});

	test('takes the plugins that the adapter could not map', () => {
		expect.assertions(1);

		expect(observe({ whole: ['other'] })).toStrictEqual({
			whole: ['other'],
			excerpts: [],
			reasons: ['unmapped'],
		});
	});

	test('rejects an excerpt or a plugin that the session did not load', () => {
		expect.assertions(2);

		expect(() => observe({ excerpts: ['tracker:body:skills/gone/SKILL.md'] })).toThrow(
			'No loaded plugin invokes',
		);
		expect(() => observe({ whole: ['gone'] })).toThrow('did not load');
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
		['a surface excerpt', 'cat /run/+plugins/other/skills/auto/SKILL.md', []],
	] as const)('attributes a read to its excerpt: %s', ([, call, excerpts]) => {
		expect.assertions(1);

		expect(observe({ calls: [call] }, [TRACKER, OTHER, PROBE])).toStrictEqual({
			whole: [],
			excerpts,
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

		expect(observe({ calls: [call] })).toStrictEqual({
			whole: ['tracker'],
			excerpts: [],
			reasons: ['unexplained'],
		});
	});

	test('observes every plugin whose root extends a bare root whole', () => {
		expect.assertions(1);

		const extended = { ...OTHER, name: 'tracker-v2', copy: 'tracker-v2' };

		expect(
			observe({ calls: ['ls /run/+plugins/tracker*'] }, [TRACKER, OTHER, extended]),
		).toStrictEqual({
			whole: ['tracker', 'tracker-v2'],
			excerpts: [],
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

			expect(observe({ calls: [call] })).toStrictEqual({
				whole: BOTH,
				excerpts: [],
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

		expect(observe({ calls: [call] })).toStrictEqual({
			whole: BOTH,
			excerpts: [],
			reasons: ['file'],
		});
	});

	test('observes a token for every plugin that has the file and every other plugin whole', () => {
		expect.assertions(2);

		expect(
			observe({ calls: [`cat \${CLAUDE_PLUGIN_ROOT}/skills/triage/SKILL.md`] }),
		).toStrictEqual({
			whole: ['other'],
			excerpts: [TRIAGE],
			reasons: ['unexplained'],
		});
		expect(
			observe({
				calls: [String.raw`Get-Content $env:CLAUDE_PLUGIN_ROOT\skills\ping\SKILL.md`],
			}),
		).toStrictEqual({
			whole: ['tracker'],
			excerpts: ['other:body:skills/ping/SKILL.md'],
			reasons: ['unexplained'],
		});
	});

	test('observes a token that no path follows as every plugin whole', () => {
		expect.assertions(1);

		const { whole } = observe({ calls: ['ls $CLAUDE_PLUGIN_ROOT_X/skills'] });
		expect(whole).toStrictEqual(BOTH);
	});

	test.for([
		[
			'rg -l from an ancestor directory in the live run',
			'../../../..\\+plugins\\probe\\skills\\triage.v2\\SKILL.md\r\n',
			{ whole: [], excerpts: [PROBE_TRIAGE], reasons: [] },
		],
		[
			'Get-ChildItem -Recurse from an ancestor directory, which names directories',
			`\r\n    Directory: ${TEMP}\\+plugins\\probe\\skills\\triage.v2\r\n\r\nMode                 LastWriteTime         Length Name\r\n----                 -------------         ------ ----\r\n-a----        12/06/2026     17:21             98 SKILL.md\r\n`,
			{ whole: ['probe'], excerpts: [], reasons: ['unexplained'] },
		],
		[
			'a table that cuts a path short in the live run',
			`\r\nFullName\r\n--------\r\n${CODEX_HOME}\\plugins\\cache\\ascendo\\p...\r\n`,
			{ whole: ['probe', 'tracker'], excerpts: [], reasons: ['unexplained'] },
		],
		[
			'a token that only a command spells',
			`\${CLAUDE_PLUGIN_ROOT}/skills/triage/SKILL.md`,
			{ whole: [], excerpts: [], reasons: [] },
		],
	] as const)('observes the paths of a listing: %s', ([, output, expected]) => {
		expect.assertions(1);

		expect(observe({ outputs: [output] }, [PROBE, TRACKER])).toStrictEqual(expected);
	});

	test('observes the listing of a recursive search as the files it lists, scripts included', () => {
		expect.assertions(1);

		const output = `${CODEX_HOME}\\plugins\\cache\\ascendo\\probe\\local\\.claude-plugin\\plugin.json\r\n${CODEX_HOME}\\plugins\\cache\\ascendo\\probe\\local\\skills\\triage.v2\\SKILL.md\r\n`;

		expect(observe({ outputs: [output] }, [PROBE, TRACKER])).toStrictEqual({
			whole: ['probe', 'tracker'],
			excerpts: [],
			reasons: ['file'],
		});
	});

	test('matches each line of a listing apart so that a .. on one line climbs from no earlier marker', () => {
		expect.assertions(2);

		const hits = String.raw`../../../..\+plugins\probe\skills\triage.v2\SKILL.md
../../../..\+plugins\tracker\skills\triage\SKILL.md
`.replaceAll('\n', '\r\n');
		const climb = String.raw`../../../..\+plugins\tracker\skills\triage\SKILL.md\..\..\run\SKILL.md`;

		expect(observe({ outputs: [hits] }, [PROBE, TRACKER])).toStrictEqual({
			whole: [],
			excerpts: [PROBE_TRIAGE, TRIAGE],
			reasons: [],
		});
		expect(observe({ outputs: [`${hits}${climb}`] }, [PROBE, TRACKER])).toStrictEqual({
			whole: ['probe', 'tracker'],
			excerpts: [],
			reasons: ['unexplained'],
		});
	});

	test('records each pessimization once with its call', () => {
		expect.assertions(1);

		const call = 'ls /run/+plugins/tracker/skills';
		const { pessimized } = observeSession([TRACKER, OTHER], {
			excerpts: [],
			whole: [],
			calls: [call, call],
			outputs: [],
			opaque: false,
		});

		expect(pessimized).toStrictEqual([
			{ plugin: 'tracker', reason: 'unexplained', cause: { kind: 'call', text: call } },
		]);
	});

	test('observes a surface excerpt that a name loads', () => {
		expect.assertions(1);

		expect(observe({ excerpts: ['other:body:skills/auto/SKILL.md'] })).toStrictEqual({
			whole: [],
			excerpts: ['other:body:skills/auto/SKILL.md'],
			reasons: [],
		});
	});

	test.for([
		['call', 'uv run /run/+plugins/tracker/skills/triage/scripts/sync.py'],
		['output', '/run/+plugins/tracker/skills/triage/scripts/sync.py: 3 labels'],
	] as const)(
		'observes what a declared script reads and discloses it from a %s',
		([kind, text]) => {
			expect.assertions(2);

			const reads = { calls: [], outputs: [], [`${kind}s`]: [text, text] };
			const { whole, excerpts, pessimized, disclosed } = observeSession([DECLARED, OTHER], {
				excerpts: [],
				whole: [],
				opaque: false,
				...reads,
			});

			expect({ whole, excerpts, pessimized }).toStrictEqual({
				whole: new Set<string>(),
				excerpts: new Set([SYNC, LABELS]),
				pessimized: [],
			});
			expect(disclosed).toStrictEqual([
				{
					plugin: 'tracker',
					files: ['skills/triage/scripts/sync.py'],
					cause: { kind, text },
				},
			]);
		},
	);

	test('discloses nothing for a declared script beside a plugin that runs code in every session', () => {
		expect.assertions(2);

		const call = 'uv run /run/+plugins/tracker/skills/triage/scripts/sync.py';
		const running = { ...OTHER, scope: { ...OTHER.scope, executes: true } };
		const { whole, pessimized, disclosed } = observeSession([DECLARED, running], {
			excerpts: [],
			whole: [],
			calls: [call],
			outputs: [],
			opaque: false,
		});

		expect(whole.values().toArray().sort()).toStrictEqual(BOTH);
		expect({ reasons: pessimized.map(({ reason }) => reason), disclosed }).toStrictEqual({
			reasons: ['file', 'file'],
			disclosed: [],
		});
	});

	test('discloses nothing for a declared script of a plugin that a later call makes whole', () => {
		expect.assertions(2);

		const { whole, pessimized, disclosed } = observeSession([DECLARED, OTHER], {
			excerpts: [],
			whole: [],
			calls: [
				'uv run /run/+plugins/tracker/skills/triage/scripts/sync.py',
				'cat /run/+plugins/tracker/skills/triage/scripts/label.sh.orig',
			],
			outputs: [],
			opaque: false,
		});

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
		const { whole, pessimized, disclosed } = observeSession([DECLARED, OTHER], {
			excerpts: [],
			whole: [],
			calls: [call],
			outputs: [],
			opaque: false,
		});

		expect(whole.values().toArray().sort()).toStrictEqual(BOTH);
		expect({ reasons: pessimized.map(({ reason }) => reason), disclosed }).toStrictEqual({
			reasons: ['file', 'file'],
			disclosed: [],
		});
	});
});

function observe(
	reads: Partial<SessionReads>,
	plugins: readonly SessionPlugin[] = [TRACKER, OTHER],
) {
	const { whole, excerpts, pessimized } = observeSession(plugins, {
		excerpts: [],
		whole: [],
		calls: [],
		outputs: [],
		opaque: false,
		...reads,
	});
	return {
		whole: whole.values().toArray().sort(),
		excerpts: excerpts.values().toArray().sort(),
		reasons: new Set(pessimized.map(({ reason }) => reason)).values().toArray().sort(),
	};
}
