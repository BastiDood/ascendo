import { describe, expect, test } from 'vitest';

import { restore, scrub } from './scrub.ts';

const INVOCATION = String.raw`C:\Temp\ascendo-abc`;
const HOME = String.raw`${INVOCATION}\claude\agents\0fb5`;
/** The spelling of `HOME` inside a JSON string. */
const ESCAPED_HOME = String.raw`C:\\Temp\\ascendo-abc\\claude\\agents\\0fb5`;

const recorded = {
	invocation: { path: INVOCATION, aliases: { drive: '/c/Temp/ascendo-abc' } },
	cwd: {
		path: `${HOME}\\workspace`,
		aliases: { drive: '/c/Temp/ascendo-abc/claude/agents/0fb5/workspace' },
	},
	home: { path: HOME, aliases: { drive: '/c/Temp/ascendo-abc/claude/agents/0fb5' } },
	plugins: {
		probe: { path: String.raw`X:\projects\plugin`, aliases: { drive: '/x/projects/plugin' } },
	},
	session: '5b3f2c1a-8d4e-4f6b-9a7c-2e1d0f9b8a6c',
};

describe(scrub, () => {
	test('replaces escaped, plain, and POSIX spellings of every location', () => {
		expect.assertions(1);

		const spellings = [
			String.raw`${ESCAPED_HOME}\\workspace`,
			String.raw`${HOME}\workspace\notes.md`,
			'X:/projects/plugin/skills/hello',
			String.raw`${ESCAPED_HOME}\\.claude\\projects\\session\\1.jsonl`,
			String.raw`C:\\Temp\\ascendo-abc\\+plugins\\plugins`,
		];

		expect(spellings.map(spelling => scrub(spelling, recorded))).toStrictEqual([
			'{{ascendo:cwd}}',
			String.raw`{{ascendo:cwd}}\notes.md`,
			'{{ascendo:plugin:probe}}/skills/hello',
			String.raw`{{ascendo:home}}\\.claude\\projects\\session\\1.jsonl`,
			String.raw`{{ascendo:invocation}}\\+plugins\\plugins`,
		]);
	});

	test('replaces each alias with a placeholder of its kind', () => {
		expect.assertions(1);

		expect(scrub(`cd ${recorded.cwd.aliases.drive}`, recorded)).toBe(
			'cd {{ascendo:cwd:drive}}',
		);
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

		expect(scrub('/tmp/run/a', locations)).toBe('{{ascendo:cwd}}/a');
	});

	test('does not split a location that contains another one', () => {
		expect.assertions(2);

		const nested = {
			invocation: { path: '/tmp', aliases: {} },
			cwd: { path: '/tmp/home/workspace', aliases: {} },
			home: { path: '/tmp/home', aliases: {} },
			plugins: {},
			session: 's',
		};

		expect(scrub('/tmp/home/workspace/a', nested)).toBe('{{ascendo:cwd}}/a');
		expect(scrub('/tmp/home/.claude/a', nested)).toBe('{{ascendo:home}}/.claude/a');
	});

	test('replaces the state of the harness outside the home', () => {
		expect.assertions(2);

		const outside = {
			invocation: { path: '/tmp', aliases: {} },
			cwd: { path: '/tmp/agents/0fb5/workspace', aliases: {} },
			home: { path: '/tmp/agents/0fb5', aliases: {} },
			state: { path: '/tmp/agents/+state/0fb5', aliases: { url: 'file:///tmp/s' } },
			plugins: {},
		};
		const text = '/tmp/agents/+state/0fb5/plugins/a file:///tmp/s/sessions';
		const scrubbed = scrub(text, outside);

		expect(scrubbed).toBe('{{ascendo:state}}/plugins/a {{ascendo:state:url}}/sessions');
		expect(restore(scrubbed, outside)).toBe(text);
	});

	test('leaves the plugin alone in the baseline condition', () => {
		expect.assertions(1);

		const baseline = { ...recorded, plugins: {} };

		expect(scrub('X:/projects/plugin', baseline)).toBe('X:/projects/plugin');
	});
});

describe(restore, () => {
	test('a scrubbed transcript resolves against the locations of a new run', () => {
		expect.assertions(1);

		const current = {
			invocation: { path: '/home/ci', aliases: {} },
			cwd: { path: '/home/ci/run/workspace', aliases: { drive: '/home/ci/run/workspace' } },
			home: { path: '/home/ci/run', aliases: { drive: '/home/ci/run' } },
			plugins: {},
			session: 'new',
		};
		const scrubbed = scrub(String.raw`${ESCAPED_HOME}\\workspace\\notes.md`, recorded);

		expect(restore(scrubbed, current)).toBe(String.raw`/home/ci/run/workspace\\notes.md`);
	});

	test('writes an alias back in the spelling of its kind', () => {
		expect.assertions(1);

		const current = {
			...recorded,
			cwd: { path: String.raw`D:\ci\run`, aliases: { drive: '/d/ci/run' } },
		};
		expect(restore('cd {{ascendo:cwd:drive}}', current)).toBe('cd /d/ci/run');
	});

	test('escapes a Windows path for its JSON string', () => {
		expect.assertions(1);

		expect(restore('{{ascendo:cwd}}', recorded)).toBe(String.raw`${ESCAPED_HOME}\\workspace`);
	});
});
