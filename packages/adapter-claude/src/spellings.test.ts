import { locationsOf, restore, scrubRecording } from '@ascendo/adapter/recording';
import { assert, describe, expect, test } from 'vitest';

import { shellOf, spellIn } from './spellings.ts';

const TEMP = String.raw`C:\Users\someone\AppData\Local\Temp`;

interface Machine {
	readonly temp: string;
	readonly invocation: string;
	readonly home: string;
	readonly cwd: string;
	readonly plugin: string;
}

const RECORDED_HOME = `${TEMP}\\ascendo-a\\claude\\+agents\\0fb5`;

const recorded = {
	temp: TEMP,
	invocation: `${TEMP}\\ascendo-a`,
	home: RECORDED_HOME,
	cwd: `${RECORDED_HOME}\\+workspace`,
	plugin: String.raw`X:\projects\plugin`,
};

describe('a recording', () => {
	test('names no path of the machine that recorded it in any spelling', () => {
		expect.assertions(2);

		const scrubbed = scrubRecording(textOf(recorded), locationsIn(recorded, 'recorded'));
		expect(scrubbed).not.toContain('someone');
		expect(scrubbed).not.toContain('ascendo-');
	});

	test('restores each spelling in the form of the machine that resumes it', () => {
		expect.assertions(2);

		const windows = {
			temp: String.raw`D:\Temp`,
			invocation: String.raw`D:\Temp\ascendo-c`,
			home: String.raw`D:\Temp\ascendo-c\claude\+agents\9a1e`,
			cwd: String.raw`D:\Temp\ascendo-c\claude\+agents\9a1e\+workspace`,
			plugin: String.raw`E:\checkout\plugin`,
		};
		const scrubbed = scrubRecording(textOf(recorded), locationsIn(recorded, 'recorded'));
		expect(restore(scrubbed, locationsIn(windows, 'resumed'))).toBe(textOf(windows));
		const linux = {
			temp: '/tmp',
			invocation: '/tmp/ascendo-c',
			home: '/tmp/ascendo-c/claude/+agents/9a1e',
			cwd: '/tmp/ascendo-c/claude/+agents/9a1e/+workspace',
			plugin: '/home/ci/plugin',
		};
		expect(restore(scrubbed, locationsIn(linux, 'resumed'))).toBe(
			[
				linux.cwd,
				linux.cwd,
				String.raw`${linux.cwd}\n${linux.home}`,
				String.raw`/home/ci/plugin\\skills\\triage`,
				String.raw`/tmp/ascendo-c/claude/+agents/9a1e\\.claude\\projects\\session\\1.jsonl`,
			].join(' '),
		);
	});
});

describe(shellOf, () => {
	test('writes a Windows path below the temp folder below /tmp and any other one by its drive', () => {
		expect.assertions(3);

		expect(shellOf(TEMP, TEMP)).toBe('/tmp');
		expect(shellOf(String.raw`X:\projects\plugin`, TEMP)).toBe('/x/projects/plugin');
		expect(shellOf(`${TEMP}orary`, TEMP)).toBe('/c/Users/someone/AppData/Local/Temporary');
	});
});

/**
 * Each spelling that Claude Code and Git Bash write on Windows in the form that a string of a
 * transcript line holds. The JSON string escapes each backslash and each line break.
 */
function textOf({ home, cwd, plugin }: Machine) {
	return [
		escaped(cwd),
		driveForm(cwd),
		String.raw`${gitBash(cwd)}\n${gitBash(home)}`,
		escaped(`${plugin}\\skills\\triage`),
		escaped(`${home}\\.claude\\projects\\session\\1.jsonl`),
	].join(' ');
}

/** The path as a JSON string holds it, written out by hand. */
function escaped(path: string) {
	return path.replaceAll('\\', String.raw`\\`);
}

function locationsIn({ temp, invocation, home, cwd, plugin }: Machine, session: string) {
	return locationsOf(
		{ invocation, cwd, home, session },
		[{ name: 'triage', root: plugin }],
		path => spellIn(temp, path),
	);
}

/** The drive form, written out by hand so that the test does not use the code that it checks. */
function driveForm(path: string) {
	const [drive = '', ...rest] = path.split('\\');
	return `/${drive.slice(0, 1).toLowerCase()}/${rest.join('/')}`;
}

/** The Git Bash form of a path below the temp folder of the line, written out by hand. */
function gitBash(path: string) {
	const [, below = '', ...rest] = path.split('\\Temp\\');
	assert(rest.length === 0);
	return `/tmp/${below.replaceAll('\\', '/')}`;
}
