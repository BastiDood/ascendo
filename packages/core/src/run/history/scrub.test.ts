import { describe, expect, test } from 'vitest';

import { restore, scrub } from './scrub.ts';

const recorded = {
	cwd: { path: String.raw`C:\Temp\ascendo-abc`, aliases: { drive: '/c/Temp/ascendo-abc' } },
	config: {
		path: String.raw`C:\Temp\ascendo-config-xyz`,
		aliases: { drive: '/c/Temp/ascendo-config-xyz' },
	},
	home: {
		path: String.raw`C:\Temp\ascendo-home-xyz`,
		aliases: { drive: '/c/Temp/ascendo-home-xyz' },
	},
	plugins: {
		probe: { path: String.raw`X:\projects\plugin`, aliases: { drive: '/x/projects/plugin' } },
	},
	session: '5b3f2c1a-8d4e-4f6b-9a7c-2e1d0f9b8a6c',
};

describe(scrub, () => {
	test('replaces escaped, plain, and POSIX spellings of every location', () => {
		expect.assertions(1);

		const line = JSON.stringify({
			cwd: recorded.cwd.path,
			file: `${recorded.cwd.path}\\notes.md`,
			skill: 'X:/projects/plugin/skills/hello',
			transcript: `${recorded.config.path}\\projects\\run\\1.jsonl`,
		});
		const scrubbed = scrub(line, recorded);

		expect(JSON.parse(scrubbed)).toStrictEqual({
			cwd: '{{ascendo:cwd}}',
			file: String.raw`{{ascendo:cwd}}\notes.md`,
			skill: '{{ascendo:plugin:probe}}/skills/hello',
			transcript: String.raw`{{ascendo:config}}\projects\run\1.jsonl`,
		});
	});

	test('replaces each alias with a placeholder of its kind', () => {
		expect.assertions(1);

		const line = JSON.stringify({ git: { cwd: '/c/Temp/ascendo-abc' } });

		expect(JSON.parse(scrub(line, recorded))).toStrictEqual({
			git: { cwd: '{{ascendo:cwd:drive}}' },
		});
	});

	test('names a path by its native placeholder when an alias spells it the same', () => {
		expect.assertions(1);

		const posix = { path: '/tmp/run', aliases: { drive: '/tmp/run' } };
		const locations = { cwd: posix, config: posix, home: posix, plugins: {} };

		expect(scrub('"/tmp/run/a"', locations)).toBe('"{{ascendo:cwd}}/a"');
	});

	test('does not split a location that contains another one', () => {
		expect.assertions(1);

		const nested = {
			cwd: { path: '/tmp/run', aliases: {} },
			config: { path: '/tmp/run-config', aliases: {} },
			home: { path: '/tmp/run-home', aliases: {} },
			plugins: {},
			session: 's',
		};

		expect(scrub('"/tmp/run-config/a"', nested)).toBe('"{{ascendo:config}}/a"');
	});

	test('leaves the plugin alone in the baseline arm', () => {
		expect.assertions(1);

		const baseline = { ...recorded, plugins: {} };

		expect(scrub('X:/projects/plugin', baseline)).toBe('X:/projects/plugin');
	});
});

describe(restore, () => {
	test('a scrubbed transcript resolves against the locations of a new run', () => {
		expect.assertions(1);

		const line = JSON.stringify({ file: `${recorded.cwd.path}\\notes.md` });
		const current = {
			cwd: { path: '/home/ci/run', aliases: { drive: '/home/ci/run' } },
			config: { path: '/home/ci/config', aliases: { drive: '/home/ci/config' } },
			home: { path: '/home/ci/home', aliases: { drive: '/home/ci/home' } },
			plugins: {},
			session: 'new',
		};
		const restored = restore(scrub(line, recorded), current);

		expect(JSON.parse(restored)).toStrictEqual({ file: String.raw`/home/ci/run\notes.md` });
	});

	test('writes an alias back in the spelling of its kind', () => {
		expect.assertions(1);

		const current = {
			...recorded,
			cwd: { path: String.raw`D:\ci\run`, aliases: { drive: '/d/ci/run' } },
		};
		const restored = restore('{"git":{"cwd":"{{ascendo:cwd:drive}}"}}', current);

		expect(JSON.parse(restored)).toStrictEqual({ git: { cwd: '/d/ci/run' } });
	});

	test('escapes a Windows path for its JSON string', () => {
		expect.assertions(1);

		const restored = restore('{"cwd":"{{ascendo:cwd}}"}', recorded);

		expect(JSON.parse(restored)).toStrictEqual({ cwd: recorded.cwd.path });
	});
});
