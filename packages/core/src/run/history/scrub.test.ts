import { describe, expect, test } from 'vitest';

import { restore, scrub } from './scrub.ts';

const recorded = {
	cwd: String.raw`C:\Temp\ascendo-abc`,
	config: String.raw`C:\Temp\ascendo-config-xyz`,
	plugins: { probe: String.raw`X:\projects\plugin` },
	session: '5b3f2c1a-8d4e-4f6b-9a7c-2e1d0f9b8a6c',
};

describe(scrub, () => {
	test('replaces escaped, plain, and POSIX spellings of every location', () => {
		expect.assertions(1);

		const line = JSON.stringify({
			cwd: recorded.cwd,
			file: `${recorded.cwd}\\notes.md`,
			skill: 'X:/projects/plugin/skills/hello',
			transcript: `${recorded.config}\\projects\\run\\1.jsonl`,
		});
		const scrubbed = scrub(line, recorded);

		expect(JSON.parse(scrubbed)).toStrictEqual({
			cwd: '{{ascendo:cwd}}',
			file: String.raw`{{ascendo:cwd}}\notes.md`,
			skill: '{{ascendo:plugin:probe}}/skills/hello',
			transcript: String.raw`{{ascendo:config}}\projects\run\1.jsonl`,
		});
	});

	test('does not split a location that contains another one', () => {
		expect.assertions(1);

		const nested = { cwd: '/tmp/run', config: '/tmp/run-config', plugins: {}, session: 's' };

		expect(scrub('"/tmp/run-config/a"', nested)).toBe('"{{ascendo:config}}/a"');
	});

	test('leaves the plugin alone in the baseline arm', () => {
		expect.assertions(1);

		const baseline = {
			cwd: recorded.cwd,
			config: recorded.config,
			plugins: {},
			session: recorded.session,
		};

		expect(scrub('X:/projects/plugin', baseline)).toBe('X:/projects/plugin');
	});
});

describe(restore, () => {
	test('a scrubbed transcript resolves against the locations of a new run', () => {
		expect.assertions(1);

		const line = JSON.stringify({ file: `${recorded.cwd}\\notes.md` });
		const current = {
			cwd: '/home/ci/run',
			config: '/home/ci/config',
			plugins: {},
			session: 'new',
		};
		const restored = restore(scrub(line, recorded), current);

		expect(JSON.parse(restored)).toStrictEqual({ file: String.raw`/home/ci/run\notes.md` });
	});

	test('escapes a Windows path for its JSON string', () => {
		expect.assertions(1);

		const restored = restore('{"cwd":"{{ascendo:cwd}}"}', recorded);

		expect(JSON.parse(restored)).toStrictEqual({ cwd: recorded.cwd });
	});
});
