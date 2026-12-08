import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { restore, scrub } from '@ascendo/core/adapter';
import { describe, expect, test } from 'vitest';

import { locationsIn } from './recording.ts';

interface Machine {
	readonly home: string;
	readonly codexHome: string;
	readonly cwd: string;
	readonly session: string;
}

const WINDOWS = process.platform === 'win32';

/** A skill of a plugin as Codex installs it below `CODEX_HOME`. */
const SKILL = 'plugins/cache/ascendo/probe/local/skills/a/SKILL.md';

const recorded = machine({
	home: join(
		WINDOWS ? String.raw`C:\Users\someone\AppData\Local\Temp` : '/home/someone/tmp',
		'ascendo-a',
		'codex',
		'agents',
		'0fb5',
	),
	session: '019a-recorded',
});

const resumed = machine({
	home: join(WINDOWS ? String.raw`D:\Temp` : '/tmp', 'ascendo-c', 'codex', 'agents', '9a1e'),
	session: '7f3e-resumed',
});

describe('a recording', () => {
	test('names no path or thread of the machine that recorded it, in any spelling', () => {
		expect.assertions(3);

		const scrubbed = scrub(textOf(recorded), locationsOf(recorded));

		expect(scrubbed).not.toContain('someone');
		expect(scrubbed).not.toContain('ascendo-');
		expect(scrubbed).not.toContain(recorded.session);
	});

	test('restores the paths and the thread of the session that resumes it', () => {
		expect.assertions(1);

		const scrubbed = scrub(textOf(recorded), locationsOf(recorded));
		const { href } = pathToFileURL(resumed.cwd);

		expect(restore(scrubbed, locationsOf(resumed))).toBe(
			[
				resumed.session,
				escaped(resumed.cwd),
				// A forward-slash path comes back native. Windows reads it too.
				`Get-Content -LiteralPath '${escaped(resumed.codexHome)}/${SKILL}'`,
				`${href}/notes.md`,
				escaped(escaped(resumed.cwd)),
			].join(' '),
		);
	});
});

/**
 * A rollout line with each spelling that Codex writes: native, forward slashes, a `file:` URL, and
 * the arguments of a tool call as a JSON string.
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

function machine({ home, session }: Pick<Machine, 'home' | 'session'>) {
	return {
		home,
		codexHome: join(dirname(home), '+state', basename(home)),
		cwd: join(home, 'workspace'),
		session,
	} satisfies Machine;
}

/** The locations of a rollout of the session on `machine`. */
function locationsOf({ session, ...place }: Machine) {
	return locationsIn({ ...place, plugins: [] }, session);
}
