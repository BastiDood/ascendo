import { describe, expect, test } from 'vitest';

import { restoring, withoutMachine } from './leak.ts';
import { locationsOf } from './paths/index.ts';

const ANA = { user: 'Ana', hostname: 'ANAS-LAPTOP', computer: 'ANAS-LAPTOP' };

describe(withoutMachine, () => {
	const invocation = '/tmp/ana/ascendo-1';
	const cwd = `${invocation}/home/work`;
	const locations = locationsOf({ invocation, cwd, home: `${invocation}/home` }, [], spell);
	const machine = { host: '/home/ana', project: '/srv/ana/app', spell };
	const text = 'Ana (ana, ANA) on anas-laptop read /srv/ana/app/b.md and a banana.';

	test('hides each name and each directory of the machine', () => {
		expect.assertions(1);

		const hidden = withoutMachine(locations, machine, ANA)(`\u0130\u0130 ${text} ${cwd}/a.md`);
		expect(hidden).toBe(
			'\u0130\u0130 {{ascendo:user}} ({{ascendo:user:lower}}, {{ascendo:user:upper}}) on {{ascendo:hostname:lower}} read {{ascendo:project}}/b.md and a banana. {{ascendo:cwd}}/a.md',
		);
	});

	test('finds a common name, a short one, and one after an escaped line break', () => {
		expect.assertions(3);

		const root = { user: 'root', hostname: '', computer: '' };
		expect(withoutMachine(locations, machine, root)('chown root:0')).toBe(
			'chown {{ascendo:user}}:0',
		);
		const al = { user: 'al', hostname: '', computer: '' };
		expect(withoutMachine(locations, machine, al)('from Al')).toBe(
			'from {{ascendo:user:capitalized}}',
		);
		expect(withoutMachine(locations, machine, ANA)(String.raw`4\nAna staff`)).toBe(
			String.raw`4\n{{ascendo:user}} staff`,
		);
	});

	test('keeps longer words and the words of a placeholder', () => {
		expect.assertions(2);

		const longer = 'banana analysis ana1';
		expect(withoutMachine(locations, machine, ANA)(longer)).toBe(longer);
		const host = { user: 'host', hostname: '', computer: '' };
		expect(withoutMachine(locations, machine, host)('{{ascendo:host:posix}}/host')).toBe(
			'{{ascendo:host:posix}}/{{ascendo:user}}',
		);
	});

	test('hides a host name with and without its domain', () => {
		expect.assertions(2);

		const names = { user: 'ana', hostname: 'desk.corp.test', computer: 'desk' };
		const named = 'ssh desk.corp.test, then desk';
		const hidden = withoutMachine(locations, machine, names)(named);
		expect(hidden).toBe('ssh {{ascendo:hostname}}, then {{ascendo:computer}}');
		expect(restoring(machine, names)(hidden)).toBe(named);
	});

	test('gives each reader their own names in the same letter case', () => {
		expect.assertions(2);

		const hidden = withoutMachine(locations, machine, ANA)(text);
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
