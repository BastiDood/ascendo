import { describe, expect, test } from 'vitest';

import { closuresOf } from './closures.ts';
import { DeclaredReadsError } from './error.ts';

const PROBE = {
	name: 'probe',
	paths: [
		'SKILL.md',
		'data/labels.json',
		'data/schema.json',
		'scripts/fetch.py',
		'scripts/label.py',
		'skills/auto/SKILL.md',
	],
	holders: new Set(['skills/auto/SKILL.md']),
};

describe(closuresOf, () => {
	test('gives a program itself, its files, and the reads of each program that it reaches', () => {
		expect.assertions(1);

		const reads = closuresOf(
			PROBE,
			new Map([
				['scripts/fetch.py', ['scripts/label.py']],
				['scripts/label.py', ['data/']],
				['skills/auto/SKILL.md', []],
			]),
		);
		expect(sorted(reads)).toStrictEqual({
			'scripts/fetch.py': [
				'data/labels.json',
				'data/schema.json',
				'scripts/fetch.py',
				'scripts/label.py',
			],
			'scripts/label.py': ['data/labels.json', 'data/schema.json', 'scripts/label.py'],
			'skills/auto/SKILL.md': ['skills/auto/SKILL.md'],
		});
	});

	test('ends for programs that read each other', () => {
		expect.assertions(1);

		const reads = closuresOf(
			PROBE,
			new Map([
				['scripts/fetch.py', ['scripts/label.py']],
				['scripts/label.py', ['scripts/fetch.py']],
			]),
		);
		expect(sorted(reads)).toStrictEqual({
			'scripts/fetch.py': ['scripts/fetch.py', 'scripts/label.py'],
			'scripts/label.py': ['scripts/fetch.py', 'scripts/label.py'],
		});
	});

	test.for([
		['a program that is no file', ['scripts/*.py', []], 'could not find `scripts/*.py`'],
		['another letter case', ['Scripts/label.py', []], 'could not find `Scripts/label.py`'],
		[
			'Markdown that holds no code',
			['SKILL.md', []],
			'`SKILL.md` is a Markdown file with no executable code',
		],
		[
			'a pattern without a file',
			['scripts/label.py', ['Data/']],
			'The pattern `Data/` does not match any plugin files.',
		],
	] as const)('rejects %s', ([, entry, problem]) => {
		expect.assertions(2);

		const declared = new Map<string, readonly string[]>([entry]);
		expect(() => closuresOf(PROBE, declared)).toThrow(DeclaredReadsError);
		expect(() => closuresOf(PROBE, declared)).toThrow(problem);
	});
});

function sorted(reads: ReadonlyMap<string, ReadonlySet<string>>) {
	return Object.fromEntries(
		reads.entries().map(([program, reached]) => [program, reached.values().toArray().sort()]),
	);
}
