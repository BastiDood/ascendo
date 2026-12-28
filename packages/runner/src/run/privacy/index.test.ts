import { locationsOf } from '@ascendo/adapter/locations';
import { describe, expect, test } from 'vitest';

import { restoring, Redaction } from './index.ts';

const ANA = { user: 'Ana', hostname: 'ANAS-LAPTOP', computer: 'ANAS-LAPTOP' };

describe(Redaction, () => {
	const invocation = '/tmp/ana/ascendo-1';
	const cwd = `${invocation}/home/work`;
	const locations = locationsOf({ invocation, cwd, home: `${invocation}/home` }, spell, []);
	const machine = { host: '/home/ana', project: '/srv/ana/app', spell };
	const text = 'Ana (ana, ANA) on anas-laptop read /srv/ana/app/b.md and a banana.';

	test('hides each name and each directory of the machine', () => {
		expect.assertions(1);

		const hidden = new Redaction(locations, machine, ANA).scrub(
			`\u0130\u0130 ${text} ${cwd}/a.md`,
		);
		expect(hidden).toBe(
			'\u0130\u0130 {{ascendo:user}} ({{ascendo:user:lower}}, {{ascendo:user:upper}}) on {{ascendo:hostname:lower}} read {{ascendo:project}}/b.md and a banana. {{ascendo:cwd}}/a.md',
		);
	});

	test('finds a common name, a short one, and one after an escaped line break', () => {
		expect.assertions(3);

		const root = { user: 'root', hostname: '', computer: '' };
		expect(new Redaction(locations, machine, root).scrub('chown root:0')).toBe(
			'chown {{ascendo:user}}:0',
		);
		const al = { user: 'al', hostname: '', computer: '' };
		expect(new Redaction(locations, machine, al).scrub('from Al')).toBe(
			'from {{ascendo:user:capitalized}}',
		);
		expect(new Redaction(locations, machine, ANA).scrub(String.raw`4\nAna staff`)).toBe(
			String.raw`4\n{{ascendo:user}} staff`,
		);
	});

	test('keeps longer words and the words of a placeholder', () => {
		expect.assertions(2);

		const longer = 'banana analysis ana1';
		expect(new Redaction(locations, machine, ANA).scrub(longer)).toBe(longer);
		const host = { user: 'host', hostname: '', computer: '' };
		const { identifiers } = new Redaction(locations, machine, host);
		expect(identifiers('{{ascendo:host:posix}}/host')).toBe(
			'{{ascendo:host:posix}}/{{ascendo:user}}',
		);
	});

	test('gives a placeholder that the text itself spells back as it was', () => {
		expect.assertions(3);

		const literal = '{{ascendo:user}} {{ascendo::project}} {{ascendo:cwd}} {{ascendo:';
		const redaction = new Redaction(locations, machine, ANA);
		const hidden = redaction.scrub(`${literal} Ana`);
		expect(restoring(machine, ANA)(hidden)).toBe(`${literal} Ana`);

		// A warning quotes a text that is already encoded.
		expect(redaction.rescrub(hidden)).toBe(hidden);
		// The harness has put this one into its log before.
		expect(redaction.scrub('{{ascendo:credential}}')).toBe('{{ascendo:credential}}');
	});

	test('hides a host name with and without its domain', () => {
		expect.assertions(2);

		const names = { user: 'ana', hostname: 'desk.corp.test', computer: 'desk' };
		const named = 'ssh desk.corp.test, then desk';
		const hidden = new Redaction(locations, machine, names).scrub(named);
		expect(hidden).toBe('ssh {{ascendo:hostname}}, then {{ascendo:computer}}');
		expect(restoring(machine, names)(hidden)).toBe(named);
	});

	test('gives each reader their own names in the same letter case', () => {
		expect.assertions(2);

		const hidden = new Redaction(locations, machine, ANA).scrub(text);
		expect(restoring(machine, ANA)(hidden)).toBe(text);
		const lee = { host: '/home/lee', project: '/work/app', spell };
		expect(restoring(lee, { user: 'lee', hostname: 'desk', computer: 'desk' })(hidden)).toBe(
			'lee (lee, LEE) on desk read /work/app/b.md and a banana.',
		);
	});
});

function spell() {
	return {};
}
