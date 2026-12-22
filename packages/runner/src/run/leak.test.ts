import { describe, expect, test } from 'vitest';

import { namesMachine, personalNames, withoutMachine } from './leak.ts';
import { locationsOf } from './paths/index.ts';

describe(namesMachine, () => {
	const names = personalNames(['Ana', 'ANAS-LAPTOP']);

	test('finds a name as a word of its own in any letter case', () => {
		expect.assertions(3);

		expect(namesMachine('owner: ana', names)).toBe(true);
		expect(namesMachine('{"host":"anas-laptop.local"}', names)).toBe(true);
		expect(namesMachine('banana analysis, then ANA', names)).toBe(true);
	});

	test('finds a name right after an escaped line break in JSON text', () => {
		expect.assertions(2);

		expect(namesMachine(JSON.stringify('total 4\nAna staff'), names)).toBe(true);
		expect(namesMachine(JSON.stringify('a tana'), names)).toBe(false);
	});

	test('takes no word of a placeholder for a name', () => {
		expect.assertions(2);

		const host = personalNames(['host']);
		expect(namesMachine('{{ascendo:host:posix}}/a', host)).toBe(false);
		expect(namesMachine('{{ascendo:host}}/host', host)).toBe(true);
	});

	test('ignores a name inside a longer word', () => {
		expect.assertions(1);

		expect(namesMachine('banana analysis ana1', names)).toBe(false);
	});
});

test('replaces each name that is no part of a known directory', () => {
	expect.assertions(1);

	const invocation = '/tmp/ana/ascendo-1';
	const cwd = `${invocation}/home/work`;
	const locations = locationsOf({ invocation, cwd, home: `${invocation}/home` }, [], spell);
	const machine = { host: '/home/ana', project: '/srv/ana/app', spell };
	const names = personalNames(['Ana', 'Ana-Laptop']);
	const text = `\u0130\u0130 Ana on ANA-LAPTOP read ${cwd}/a.md, /srv/ana/app/b.md, and a banana.`;

	expect(withoutMachine(text, locations, machine, names)).toBe(
		'\u0130\u0130 {{ascendo:name}} on {{ascendo:name}} read {{ascendo:cwd}}/a.md, {{ascendo:project}}/b.md, and a banana.',
	);
});

function spell() {
	return {};
}

test('takes every name of the machine, however common or short', () => {
	expect.assertions(1);

	const names = personalNames(['runner', 'Root', 'al', '']);
	expect(names.values().toArray()).toStrictEqual(['runner', 'root', 'al']);
});
