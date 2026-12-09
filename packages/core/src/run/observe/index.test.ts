import { describe, expect, test } from 'vitest';

import type { Root, SessionReads, Unit } from '#adapter/harness.ts';

import { observeSession, type SessionPlugin } from './index.ts';
import { pathTrieOf } from './mention.ts';

const TOKENS = [
	`\${CLAUDE_PLUGIN_ROOT}`,
	'$CLAUDE_PLUGIN_ROOT',
	'%CLAUDE_PLUGIN_ROOT%',
	'$env:CLAUDE_PLUGIN_ROOT',
].map(marker => ({ marker, path: '' }) satisfies Root);

const CODEX = '.codex/plugins/cache/ascendo/';

const TRACKER = {
	name: 'tracker',
	copy: 'tracker',
	trie: pathTrieOf([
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
	]),
	scope: {
		units: [
			unit('skills/triage/SKILL.md', {
				names: ['tracker:triage'],
				members: [
					{ path: 'skills/triage/SKILL.md', part: 'body' },
					{ path: 'skills/triage/notes.md.txt', part: 'file' },
					{ path: 'skills/triage/scripts/label.sh', part: 'file' },
				],
			}),
			unit('skills/triage/notes.md'),
			unit('skills/triage/references/labels.md'),
			unit('skills/triage/references/labels.md.v2.md'),
			unit('skills/run/SKILL.md', { executes: true }),
			unit('skills/caf\u00E9/SKILL.md'),
			unit('agents/reviewer.md', { includes: ['skills/triage/SKILL.md'] }),
		],
		executes: false,
		roots: [...TOKENS, { marker: CODEX, path: 'tracker/local/' }],
	},
} satisfies SessionPlugin;

const OTHER = {
	name: 'other',
	copy: 'other',
	trie: pathTrieOf(['.claude-plugin/plugin.json', 'skills/ping/SKILL.md']),
	scope: {
		units: [unit('skills/ping/SKILL.md')],
		executes: false,
		roots: [...TOKENS, { marker: CODEX, path: 'other/local/' }],
	},
} satisfies SessionPlugin;

/** The probe plugin of the live runs in the form that Codex installs. */
const PROBE = {
	name: 'probe',
	copy: 'probe',
	trie: pathTrieOf([
		'.claude-plugin/plugin.json',
		'agents/lint.v2 x.md',
		'agents/reviewer.md',
		'commands/hello.md',
		'skills/triage.v2/SKILL.md',
	]),
	scope: {
		units: [unit('skills/triage.v2/SKILL.md')],
		executes: false,
		roots: [{ marker: CODEX, path: 'probe/local/' }],
	},
} satisfies SessionPlugin;

function unit(anchor: string, more: Partial<Unit> = {}) {
	return {
		anchor,
		kind: 'skill',
		names: [],
		members: [{ path: anchor, part: 'body' }],
		includes: [],
		executes: false,
		...more,
	} satisfies Unit;
}

const TRIAGE = 'tracker:skills/triage/SKILL.md';
const LABELS = 'tracker:skills/triage/references/labels.md';
const LABELS_V2 = 'tracker:skills/triage/references/labels.md.v2.md';
const PROBE_TRIAGE = 'probe:skills/triage.v2/SKILL.md';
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
			units: [],
			reasons: ['opaque'],
		});
		expect(observe({ opaque: true }, [])).toStrictEqual({ whole: [], units: [], reasons: [] });
	});

	test('closes the units that the harness loaded over their includes', () => {
		expect.assertions(1);

		expect(observe({ units: ['tracker:agents/reviewer.md'] })).toStrictEqual({
			whole: [],
			units: ['tracker:agents/reviewer.md', TRIAGE],
			reasons: [],
		});
	});

	test('observes every loaded plugin whole for a loaded unit that runs code', () => {
		expect.assertions(1);

		expect(observe({ units: ['tracker:skills/run/SKILL.md'] })).toStrictEqual({
			whole: BOTH,
			units: ['tracker:skills/run/SKILL.md'],
			reasons: ['executes'],
		});
	});

	test('takes the plugins that the adapter could not map', () => {
		expect.assertions(1);

		expect(observe({ whole: ['other'] })).toStrictEqual({
			whole: ['other'],
			units: [],
			reasons: ['unmapped'],
		});
	});

	test('rejects a unit or a plugin that the session did not load', () => {
		expect.assertions(2);

		expect(() => observe({ units: ['tracker:skills/gone/SKILL.md'] })).toThrow('no unit');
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
			['tracker:skills/caf\u00E9/SKILL.md'],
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
	] as const)('attributes a read to its unit: %s', ([, call, units]) => {
		expect.assertions(1);

		expect(observe({ calls: [call] }, [TRACKER, OTHER, PROBE])).toStrictEqual({
			whole: [],
			units,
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
			units: [],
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
			units: [],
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
				units: [],
				reasons: ['unexplained'],
			});
		},
	);

	test.for([
		['a script', 'bash /run/+plugins/tracker/skills/triage/scripts/label.sh', [TRIAGE]],
		[
			'a glob after a file name that reaches data',
			'cat /run/+plugins/tracker/skills/triage/notes.md*',
			[TRIAGE, 'tracker:skills/triage/notes.md'],
		],
		['a manifest', 'cat /run/+plugins/other/.claude-plugin/plugin.json', []],
	] as const)(
		'observes every plugin whole for a file that is not inert: %s',
		([, call, units]) => {
			expect.assertions(1);

			expect(observe({ calls: [call] })).toStrictEqual({
				whole: BOTH,
				units,
				reasons: ['file'],
			});
		},
	);

	test('observes a token for every plugin that has the file and every other plugin whole', () => {
		expect.assertions(2);

		expect(
			observe({ calls: [`cat \${CLAUDE_PLUGIN_ROOT}/skills/triage/SKILL.md`] }),
		).toStrictEqual({
			whole: ['other'],
			units: [TRIAGE],
			reasons: ['unexplained'],
		});
		expect(
			observe({
				calls: [String.raw`Get-Content $env:CLAUDE_PLUGIN_ROOT\skills\ping\SKILL.md`],
			}),
		).toStrictEqual({
			whole: ['tracker'],
			units: ['other:skills/ping/SKILL.md'],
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
			{ whole: [], units: [PROBE_TRIAGE], reasons: [] },
		],
		[
			'Get-ChildItem -Recurse from an ancestor directory, which names directories',
			`\r\n    Directory: ${TEMP}\\+plugins\\probe\\skills\\triage.v2\r\n\r\nMode                 LastWriteTime         Length Name\r\n----                 -------------         ------ ----\r\n-a----        12/06/2026     17:21             98 SKILL.md\r\n`,
			{ whole: ['probe'], units: [], reasons: ['unexplained'] },
		],
		[
			'a table that cuts a path short in the live run',
			`\r\nFullName\r\n--------\r\n${CODEX_HOME}\\plugins\\cache\\ascendo\\p...\r\n`,
			{ whole: ['probe', 'tracker'], units: [], reasons: ['unexplained'] },
		],
		[
			'a token that only a command spells',
			`\${CLAUDE_PLUGIN_ROOT}/skills/triage/SKILL.md`,
			{ whole: [], units: [], reasons: [] },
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
			units: [PROBE_TRIAGE],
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
			units: [PROBE_TRIAGE, TRIAGE],
			reasons: [],
		});
		expect(observe({ outputs: [`${hits}${climb}`] }, [PROBE, TRACKER])).toStrictEqual({
			whole: ['probe', 'tracker'],
			units: [PROBE_TRIAGE, TRIAGE],
			reasons: ['unexplained'],
		});
	});

	test('records each pessimization once with its call', () => {
		expect.assertions(1);

		const call = 'ls /run/+plugins/tracker/skills';
		const { pessimized } = observeSession([TRACKER, OTHER], {
			units: [],
			whole: [],
			calls: [call, call],
			outputs: [],
			opaque: false,
		});

		expect(pessimized).toStrictEqual([
			{ plugin: 'tracker', reason: 'unexplained', cause: { kind: 'call', text: call } },
		]);
	});
});

function observe(
	reads: Partial<SessionReads>,
	plugins: readonly SessionPlugin[] = [TRACKER, OTHER],
) {
	const { whole, units, pessimized } = observeSession(plugins, {
		units: [],
		whole: [],
		calls: [],
		outputs: [],
		opaque: false,
		...reads,
	});
	return {
		whole: [...whole].sort(),
		units: [...units].sort(),
		reasons: [...new Set(pessimized.map(({ reason }) => reason))].sort(),
	};
}
