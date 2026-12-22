import { describe, expect, test } from 'vitest';

import { declaredReadsOf, DeclaredReadsError } from './reads.ts';

const PATHS = [
	'SKILL.md',
	'data/labels.json',
	'data/schema.json',
	'scripts/fetch.py',
	'scripts/label.py',
	'scripts/render.py',
	'templates/page.html',
	'templates/row.html',
];

describe(declaredReadsOf, () => {
	test('lets the files of one entry read each other and its reads', () => {
		expect.assertions(1);

		const reads = declaredReadsOf('probe', PATHS, [
			{ files: ['scripts/*.py'], reads: ['templates/'] },
		]);

		const reached = [
			'scripts/fetch.py',
			'scripts/label.py',
			'scripts/render.py',
			'templates/page.html',
			'templates/row.html',
		];

		expect(sorted(reads)).toStrictEqual({
			'scripts/fetch.py': reached,
			'scripts/label.py': reached,
			'scripts/render.py': reached,
		});
	});

	test('follows a script that another entry selects through every entry that it reaches', () => {
		expect.assertions(1);

		const reads = declaredReadsOf('probe', PATHS, [
			{ files: ['scripts/render.py'], reads: ['scripts/label.py', 'templates/page.html'] },
			{ files: ['scripts/label.py'], reads: ['scripts/fetch.py'] },
			{ files: ['scripts/fetch.py'], reads: ['data/labels.json'] },
		]);

		expect(sorted(reads)).toStrictEqual({
			'scripts/fetch.py': ['data/labels.json', 'scripts/fetch.py'],
			'scripts/label.py': ['data/labels.json', 'scripts/fetch.py', 'scripts/label.py'],
			'scripts/render.py': [
				'data/labels.json',
				'scripts/fetch.py',
				'scripts/label.py',
				'scripts/render.py',
				'templates/page.html',
			],
		});
	});

	test('gives the scripts of a cycle one closure', () => {
		expect.assertions(2);

		const reads = declaredReadsOf('probe', PATHS, [
			{ files: ['scripts/label.py'], reads: ['scripts/render.py', 'data/labels.json'] },
			{ files: ['scripts/render.py'], reads: ['scripts/label.py', 'templates/row.html'] },
			{ files: ['scripts/fetch.py'], reads: ['scripts/label.py'] },
		]);

		const cycle = [
			'data/labels.json',
			'scripts/label.py',
			'scripts/render.py',
			'templates/row.html',
		];

		expect(sorted(reads)).toStrictEqual({
			'scripts/fetch.py': ['data/labels.json', 'scripts/fetch.py', ...cycle.slice(1)],
			'scripts/label.py': cycle,
			'scripts/render.py': cycle,
		});
		expect(reads.get('scripts/label.py')).toBe(reads.get('scripts/render.py'));
	});

	test('gives a file that two entries select the union of their reads', () => {
		expect.assertions(1);

		const reads = declaredReadsOf('probe', PATHS, [
			{ files: ['scripts/label.py'], reads: ['data/labels.json'] },
			{ files: ['scripts/label.py', 'scripts/render.py'], reads: ['data/schema.json'] },
		]);

		// `render.py` can run `label.py`, which the first entry lets read the labels.
		const reached = [
			'data/labels.json',
			'data/schema.json',
			'scripts/label.py',
			'scripts/render.py',
		];

		expect(sorted(reads)).toStrictEqual({
			'scripts/label.py': reached,
			'scripts/render.py': reached,
		});
	});

	test.for([
		[
			'a files pattern that matches no file',
			{ files: ['bin/*.sh'], reads: [] },
			'The `files` pattern `bin/*.sh` matches no file.',
		],
		[
			'a reads pattern that matches no file',
			{ files: ['scripts/label.py'], reads: ['data/*.yaml'] },
			'The `reads` pattern `data/*.yaml` matches no file.',
		],
		[
			'a files pattern that selects a Markdown file',
			{ files: ['*.md'], reads: [] },
			'A `files` pattern selects `SKILL.md`.',
		],
		[
			'a pattern in another letter case',
			{ files: ['Scripts/label.py'], reads: [] },
			'The `files` pattern `Scripts/label.py` matches no file.',
		],
	] as const)('rejects %s', ([, entry, problem]) => {
		expect.assertions(2);

		expect(() => declaredReadsOf('probe', PATHS, [entry])).toThrow(DeclaredReadsError);
		expect(() => declaredReadsOf('probe', PATHS, [entry])).toThrow(
			`\`dangerouslyDeclaredReads\` of plugin \`probe\` in \`+config.ts\`: ${problem}`,
		);
	});
});

/** Each selected file with the files that it reaches, sorted. */
function sorted(reads: ReadonlyMap<string, ReadonlySet<string>>) {
	return Object.fromEntries(
		reads.entries().map(([file, reached]) => [file, reached.values().toArray().sort()]),
	);
}
