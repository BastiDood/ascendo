import { describe, expect, test } from 'vitest';

import { HiddenLocations, restoringMachine } from './index.ts';

const INVOCATION = String.raw`C:\Temp\ascendo-abc`;
const HOME = String.raw`${INVOCATION}\claude\+agents\0fb5`;
/** The spelling of `HOME` inside a JSON string. */
const ESCAPED_HOME = String.raw`C:\\Temp\\ascendo-abc\\claude\\+agents\\0fb5`;

const recorded = {
	invocation: { path: INVOCATION, aliases: { drive: '/c/Temp/ascendo-abc' } },
	cwd: {
		path: `${HOME}\\+workspace`,
		aliases: { drive: '/c/Temp/ascendo-abc/claude/+agents/0fb5/+workspace' },
	},
	home: { path: HOME, aliases: { drive: '/c/Temp/ascendo-abc/claude/+agents/0fb5' } },
	plugins: {
		probe: { path: String.raw`X:\projects\plugin`, aliases: { drive: '/x/projects/plugin' } },
	},
};

const machine = { host: '/home/ana', project: '/home/ana/app', spell: () => ({}) };

describe(HiddenLocations, () => {
	test('scrubs a Windows location inside serialized function arguments', () => {
		expect.assertions(1);
		const nested = ESCAPED_HOME.replaceAll('\\', String.raw`\\`);
		expect(new HiddenLocations(recorded, machine).replace(nested)).toBe('{{ascendo:home}}');
	});

	test('leaves the placeholders of an encoded text alone', () => {
		expect.assertions(1);

		expect(
			new HiddenLocations(recorded, machine).replace(
				`{{ascendo:home}} {{ascendo::cwd}} ${HOME}`,
			),
		).toBe('{{ascendo:home}} {{ascendo::cwd}} {{ascendo:home}}');
	});
});

describe(restoringMachine, () => {
	const session = {
		invocation: { path: String.raw`C:\Users\Ana\Temp\ascendo-a`, aliases: {} },
		cwd: { path: String.raw`C:\Users\Ana\Temp\ascendo-a\h\w`, aliases: {} },
		home: { path: String.raw`C:\Users\Ana\Temp\ascendo-a\h`, aliases: {} },
		plugins: {},
	};
	const ana = {
		host: String.raw`C:\Users\Ana`,
		project: String.raw`C:\Users\Ana\work\app`,
		spell: (path: string) => ({ drive: path.replace('C:', '/c').replaceAll('\\', '/') }),
	};

	test('gives each spelling back as it was', () => {
		expect.assertions(2);

		const stored = JSON.stringify({
			native: String.raw`${ana.project}\evals`,
			posix: 'C:/Users/Ana/.ssh/config',
			drive: '/c/Users/Ana/notes.md',
			nested: JSON.stringify({ path: ana.host }),
		});
		const scrubbed = new HiddenLocations(session, ana).replace(stored);
		expect(scrubbed).not.toContain('Ana');
		expect(restoringMachine(ana)(scrubbed)).toBe(stored);
	});

	test('gives another user the directories of that user', () => {
		expect.assertions(1);

		const scrubbed = new HiddenLocations(session, ana).replace('"C:/Users/Ana/work/app/a.md"');
		const lee = { host: '/home/lee', project: '/home/lee/app', spell: () => ({}) };
		expect(restoringMachine(lee)(scrubbed)).toBe('"/home/lee/app/a.md"');
	});

	test('replaces the directories of a container too', () => {
		expect.assertions(1);

		const container = { host: '/root', project: '/app', spell: () => ({}) };
		expect(new HiddenLocations(session, container).replace('/app/a.md /root/b.md')).toBe(
			'{{ascendo:project}}/a.md {{ascendo:host}}/b.md',
		);
	});
});

describe('the spellings of a location', () => {
	test('replaces escaped, plain, and POSIX spellings of every location', () => {
		expect.assertions(1);

		const spellings = [
			String.raw`${ESCAPED_HOME}\\+workspace`,
			String.raw`${HOME}\+workspace\notes.md`,
			'X:/projects/plugin/skills/hello',
			String.raw`${ESCAPED_HOME}\\.claude\\projects\\session\\1.jsonl`,
			String.raw`C:\\Temp\\ascendo-abc\\+plugins\\plugins`,
		];

		expect(
			spellings.map(spelling => new HiddenLocations(recorded, machine).replace(spelling)),
		).toStrictEqual([
			'{{ascendo:cwd}}',
			String.raw`{{ascendo:cwd}}\notes.md`,
			'{{ascendo:plugin:probe}}/skills/hello',
			String.raw`{{ascendo:home}}\\.claude\\projects\\session\\1.jsonl`,
			String.raw`{{ascendo:invocation}}\\+plugins\\plugins`,
		]);
	});

	test('replaces each alias with a placeholder of its kind', () => {
		expect.assertions(1);

		expect(
			new HiddenLocations(recorded, machine).replace(`cd ${recorded.cwd.aliases.drive}`),
		).toBe('cd {{ascendo:cwd:drive}}');
	});

	test('names a path by its native placeholder when an alias spells it the same', () => {
		expect.assertions(1);

		const posix = { path: '/tmp/run', aliases: { drive: '/tmp/run' } };
		const locations = {
			invocation: { path: '/tmp', aliases: {} },
			cwd: posix,
			home: posix,
			plugins: {},
		};

		expect(new HiddenLocations(locations, machine).replace('/tmp/run/a')).toBe(
			'{{ascendo:cwd}}/a',
		);
	});

	test('does not split a location that contains another one', () => {
		expect.assertions(2);

		const nested = {
			invocation: { path: '/tmp', aliases: {} },
			cwd: { path: '/tmp/home/+workspace', aliases: {} },
			home: { path: '/tmp/home', aliases: {} },
			plugins: {},
			session: 's',
		};

		expect(new HiddenLocations(nested, machine).replace('/tmp/home/+workspace/a')).toBe(
			'{{ascendo:cwd}}/a',
		);
		expect(new HiddenLocations(nested, machine).replace('/tmp/home/.claude/a')).toBe(
			'{{ascendo:home}}/.claude/a',
		);
	});

	test('replaces the state of the harness outside the home', () => {
		expect.assertions(1);

		const outside = {
			invocation: { path: '/tmp', aliases: {} },
			cwd: { path: '/tmp/+agents/0fb5/+workspace', aliases: {} },
			home: { path: '/tmp/+agents/0fb5', aliases: {} },
			state: { path: '/tmp/+agents/+state/0fb5', aliases: { url: 'file:///tmp/s' } },
			plugins: {},
		};
		const text = '/tmp/+agents/+state/0fb5/plugins/a file:///tmp/s/sessions';
		const scrubbed = new HiddenLocations(outside, machine).replace(text);
		expect(scrubbed).toBe('{{ascendo:state}}/plugins/a {{ascendo:state:url}}/sessions');
	});

	test('leaves the plugin alone in the baseline condition', () => {
		expect.assertions(1);

		const baseline = { ...recorded, plugins: {} };
		expect(new HiddenLocations(baseline, machine).replace('X:/projects/plugin')).toBe(
			'X:/projects/plugin',
		);
	});
});
