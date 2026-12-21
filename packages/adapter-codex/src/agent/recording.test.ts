import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { restore, scrubRecording } from '@ascendo/adapter/recording';
import { describe, expect, test } from 'vitest';

import { locationsIn } from './recording.ts';

interface Machine {
	readonly invocation: string;
	readonly home: string;
	readonly codexHome: string;
	readonly cwd: string;
	readonly session: string;
}

const WINDOWS = process.platform === 'win32';

/** A skill of a plugin as Codex installs it below `CODEX_HOME`. */
const SKILL = 'plugins/cache/ascendo/probe/local/skills/a/SKILL.md';

const RECORDED = join(
	WINDOWS ? String.raw`C:\Users\someone\AppData\Local\Temp` : '/home/someone/tmp',
	'ascendo-a',
);
const recorded = machine({
	invocation: RECORDED,
	home: join(RECORDED, 'codex', '+agents', '0fb5'),
	session: '019a-recorded',
});

const RESUMED = join(WINDOWS ? String.raw`D:\Temp` : '/tmp', 'ascendo-c');
const resumed = machine({
	invocation: RESUMED,
	home: join(RESUMED, 'codex', '+agents', '9a1e'),
	session: '7f3e-resumed',
});

describe('a recording', () => {
	test('names no path or thread of the machine that recorded it in any spelling', () => {
		expect.assertions(3);

		const scrubbed = scrubRecording(textOf(recorded), locationsOf(recorded));
		expect(scrubbed).not.toContain('someone');
		expect(scrubbed).not.toContain('ascendo-');
		expect(scrubbed).not.toContain(recorded.session);
	});

	test('restores the paths and the thread of the session that resumes it', () => {
		expect.assertions(1);

		const scrubbed = scrubRecording(textOf(recorded), locationsOf(recorded));
		const { href } = pathToFileURL(resumed.cwd);

		expect(restore(scrubbed, locationsOf(resumed))).toBe(
			[
				resumed.session,
				escaped(resumed.cwd),
				// A forward-slash path comes back native, which Windows also reads.
				`Get-Content -LiteralPath '${escaped(resumed.codexHome)}/${SKILL}'`,
				`${href}/notes.md`,
				escaped(escaped(resumed.cwd)),
			].join(' '),
		);
	});
});

/**
 * Each spelling that Codex writes in the form that a string of a rollout line holds: native, forward
 * slashes, a `file:` URL, and a path in the arguments of a tool call. The arguments are a JSON string
 * inside the string of the line. Their path is therefore escaped twice.
 */
function textOf({ codexHome, cwd, session }: Machine) {
	const skill = `${codexHome.replaceAll('\\', '/')}/${SKILL}`;
	const { href } = pathToFileURL(cwd);
	return [
		session,
		escaped(cwd),
		`Get-Content -LiteralPath '${skill}'`,
		`${href}/notes.md`,
		escaped(escaped(cwd)),
	].join(' ');
}

/** The path as a JSON string holds it, written out by hand. */
function escaped(path: string) {
	return path.replaceAll('\\', String.raw`\\`);
}

function machine({ invocation, home, session }: Pick<Machine, 'invocation' | 'home' | 'session'>) {
	return {
		invocation,
		home,
		codexHome: join(dirname(home), '+state', basename(home)),
		cwd: join(home, '+workspace'),
		session,
	} satisfies Machine;
}

/** The locations of a rollout of the session on `machine`. */
function locationsOf({ session, ...place }: Machine) {
	return locationsIn({ ...place, plugins: [] }, session);
}
