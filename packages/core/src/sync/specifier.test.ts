import { describe, expect, test } from 'vitest';

import { parseImports, toSpecifier } from './specifier.ts';

const FILE = 'evals/+servers/tracker/get_issue/+tool.ts';
const FROM = '.ascendo/local/types';

describe('import parsing', () => {
	test('parses exact and pattern imports', () => {
		expect.assertions(1);

		const imports = parseManifest({ '#db': './src/db.ts', '#evals/*': './evals/*.ts' });

		expect(imports).toStrictEqual([
			{ kind: 'exact', key: '#db', target: './src/db.ts' },
			{
				kind: 'pattern',
				key: { prefix: '#evals/', suffix: '' },
				target: { prefix: './evals/', suffix: '.ts' },
			},
		]);
	});

	test('drops conditional targets and entries without one wildcard on each side', () => {
		expect.assertions(1);

		const imports = parseManifest({
			'#conditional': { node: './db.ts' },
			'#one-sided/*': './evals/+servers/tracker/get_issue/+tool.ts',
			'#many/*': './evals/*/*',
		});

		expect(imports).toStrictEqual([]);
	});

	test('returns no imports without an imports field', () => {
		expect.assertions(2);

		const withoutField = parseImports({ default: { name: 'project' } });
		const withoutManifest = parseImports(null);

		expect(withoutField).toStrictEqual([]);
		expect(withoutManifest).toStrictEqual([]);
	});
});

describe('specifier selection', () => {
	test('maps a covered file through a pattern import', () => {
		expect.assertions(1);

		const imports = parseManifest({ '#evals/*': './evals/*' });

		expect(toSpecifier({ imports, file: FILE, from: FROM })).toBe(
			'#evals/+servers/tracker/get_issue/+tool.ts',
		);
	});

	test('prefers the import with the longest target prefix', () => {
		expect.assertions(1);

		const imports = parseManifest({
			'#*': './*',
			'#servers/*': './evals/+servers/*',
			'#evals/*': './evals/*',
		});

		expect(toSpecifier({ imports, file: FILE, from: FROM })).toBe(
			'#servers/tracker/get_issue/+tool.ts',
		);
	});

	test('prefers an exact import over a pattern import', () => {
		expect.assertions(1);

		const imports = parseManifest({ '#evals/*': './evals/*', '#get-issue': `./${FILE}` });

		expect(toSpecifier({ imports, file: FILE, from: FROM })).toBe('#get-issue');
	});

	test('keeps the suffix of a pattern import', () => {
		expect.assertions(1);

		const imports = parseManifest({ '#tools/*.js': './evals/+servers/tracker/*.ts' });

		expect(toSpecifier({ imports, file: FILE, from: FROM })).toBe('#tools/get_issue/+tool.js');
	});

	test('falls back to a relative path when no import covers the file', () => {
		expect.assertions(1);

		const imports = parseManifest({ '#lib/*': './src/lib/*' });

		expect(toSpecifier({ imports, file: FILE, from: FROM })).toBe(
			'../../../evals/+servers/tracker/get_issue/+tool.ts',
		);
	});
});

/** Wraps an untrusted `imports` field in the namespace of an imported `package.json`. */
function parseManifest(imports: unknown) {
	return parseImports({ default: { imports } });
}
