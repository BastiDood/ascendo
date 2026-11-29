import { locationsOf, restore, scrub } from '@ascendo/core/adapter';
import { describe, expect, test } from 'vitest';

import { shellOf, spellIn } from './spellings.ts';

const TEMP = String.raw`C:\Users\someone\AppData\Local\Temp`;

interface Machine {
	readonly temp: string;
	readonly cwd: string;
	readonly config: string;
	readonly home: string;
	readonly plugin: string;
}

const recorded = {
	temp: TEMP,
	cwd: `${TEMP}\\ascendo-a\\work\\0fb5`,
	config: `${TEMP}\\ascendo-a\\config`,
	home: `${TEMP}\\ascendo-a\\home`,
	plugin: String.raw`X:\projects\plugin`,
};

describe('a recording', () => {
	test('names no path of the machine that recorded it, in any spelling', () => {
		expect.assertions(2);

		const scrubbed = scrub(lineOf(recorded), locationsIn(recorded, 'recorded'));

		expect(scrubbed).not.toContain('someone');
		expect(scrubbed).not.toContain('ascendo-');
	});

	test('restores each spelling in the form of the machine that resumes it', () => {
		expect.assertions(2);

		const windows = {
			temp: String.raw`D:\Temp`,
			cwd: String.raw`D:\Temp\ascendo-c\work\9a1e`,
			config: String.raw`D:\Temp\ascendo-c\config`,
			home: String.raw`D:\Temp\ascendo-c\home`,
			plugin: String.raw`E:\checkout\plugin`,
		};
		const linux = {
			temp: '/tmp',
			cwd: '/tmp/ascendo-c/work/9a1e',
			config: '/tmp/ascendo-c/config',
			home: '/tmp/ascendo-c/home',
			plugin: '/home/ci/plugin',
		};
		const scrubbed = scrub(lineOf(recorded), locationsIn(recorded, 'recorded'));

		expect(JSON.parse(restore(scrubbed, locationsIn(windows, 'resumed')))).toStrictEqual(
			JSON.parse(lineOf(windows)),
		);
		expect(JSON.parse(restore(scrubbed, locationsIn(linux, 'resumed')))).toStrictEqual({
			cwd: linux.cwd,
			git: { cwd: linux.cwd },
			output: `${linux.cwd}\n${linux.home}`,
			skill: String.raw`/home/ci/plugin\skills\triage`,
			transcript: String.raw`/tmp/ascendo-c/config\projects\run\1.jsonl`,
		});
	});
});

describe(shellOf, () => {
	test('writes a Windows path below the temp folder below /tmp, and any other one by its drive', () => {
		expect.assertions(3);

		expect(shellOf(TEMP, TEMP)).toBe('/tmp');
		expect(shellOf(String.raw`X:\projects\plugin`, TEMP)).toBe('/x/projects/plugin');
		expect(shellOf(`${TEMP}orary`, TEMP)).toBe('/c/Users/someone/AppData/Local/Temporary');
	});
});

/** A transcript line with each spelling that Claude Code and Git Bash write on Windows. */
function lineOf({ cwd, config, home, plugin }: Machine) {
	return JSON.stringify({
		cwd,
		git: { cwd: driveForm(cwd) },
		output: `${gitBash(cwd)}\n${gitBash(home)}`,
		skill: `${plugin}\\skills\\triage`,
		transcript: `${config}\\projects\\run\\1.jsonl`,
	});
}

function locationsIn({ temp, cwd, config, home, plugin }: Machine, session: string) {
	return locationsOf({ cwd, config, home, session }, [{ name: 'triage', root: plugin }], path =>
		spellIn(temp, path),
	);
}

/** The drive form, written out by hand so that the test does not use the code that it checks. */
function driveForm(path: string) {
	const [drive = '', ...rest] = path.split('\\');
	return `/${drive.slice(0, 1).toLowerCase()}/${rest.join('/')}`;
}

/** The Git Bash form of a path below the temp folder of the line, written out by hand. */
function gitBash(path: string) {
	const [, below = ''] = path.split(/\\Temp\\/v);
	return `/tmp/${below.replaceAll('\\', '/')}`;
}
