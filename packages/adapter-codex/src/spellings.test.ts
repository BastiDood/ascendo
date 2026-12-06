import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { locationsOf, restore, scrub } from '@ascendo/core/adapter';
import { describe, expect, test } from 'vitest';

import { spell } from './spellings.ts';

interface Machine {
	readonly home: string;
	readonly cwd: string;
	readonly session: string;
}

const WINDOWS = process.platform === 'win32';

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

		const scrubbed = scrub(lineOf(recorded), locationsIn(recorded));

		expect(scrubbed).not.toContain('someone');
		expect(scrubbed).not.toContain('ascendo-');
		expect(scrubbed).not.toContain(recorded.session);
	});

	test('restores the paths and the thread of the session that resumes it', () => {
		expect.assertions(1);

		const scrubbed = scrub(lineOf(recorded), locationsIn(recorded));
		const { href } = pathToFileURL(resumed.cwd);

		expect(JSON.parse(restore(scrubbed, locationsIn(resumed)))).toStrictEqual({
			id: resumed.session,
			cwd: resumed.cwd,
			// A forward-slash path comes back native, which Windows also reads.
			command: `Get-Content -LiteralPath '${resumed.home}/.codex/skills/a/SKILL.md'`,
			link: `${href}/notes.md`,
			arguments: JSON.stringify({ workdir: resumed.cwd }),
		});
	});
});

/**
 * A rollout line with each spelling that Codex writes: native, forward slashes, a `file:` URL, and
 * the arguments of a tool call as a JSON string.
 */
function lineOf({ home, cwd, session }: Machine) {
	const skill = `${home.replaceAll('\\', '/')}/.codex/skills/a/SKILL.md`;
	const { href } = pathToFileURL(cwd);
	return JSON.stringify({
		id: session,
		cwd,
		command: `Get-Content -LiteralPath '${skill}'`,
		link: `${href}/notes.md`,
		arguments: JSON.stringify({ workdir: cwd }),
	});
}

function machine({ home, session }: Omit<Machine, 'cwd'>) {
	return { home, cwd: join(home, 'workspace'), session } satisfies Machine;
}

function locationsIn({ home, cwd, session }: Machine) {
	return locationsOf({ cwd, home, session }, [], spell);
}
