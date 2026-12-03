import { describe, expect, test } from 'vitest';

import { IgnoreRules, patternsOf, rulesFor } from './rules.ts';

describe(patternsOf, () => {
	test('a pattern applies only below the directory of its file', () => {
		expect.assertions(4);

		const git = patternsOf('/out\n*.log\n', 'plugins/a');
		const rules = new IgnoreRules({ git, own: [] });

		expect(rules.ignoresFile('plugins/a/skills/x.log')).toBe(true);
		expect(rules.ignoresFile('plugins/b/x.log')).toBe(false);
		expect(rules.ignoresDirectory('plugins/a/out')).toBe(true);
		expect(rules.ignoresDirectory('plugins/a/deep/out')).toBe(false);
	});

	test('the characters of the directory are no wildcards', () => {
		expect.assertions(2);

		const git = patternsOf('x', 'plugins/[a]');
		const rules = new IgnoreRules({ git, own: [] });

		expect(rules.ignoresFile('plugins/[a]/x')).toBe(true);
		expect(rules.ignoresFile('plugins/a/x')).toBe(false);
	});

	test('a lone slash never ignores the directory of its file', () => {
		expect.assertions(1);

		expect(patternsOf('/\n!/\n!\n', 'plugins/a')).toStrictEqual([]);
	});
});

describe(rulesFor, () => {
	test('.ascignore restores what Git ignores, also in a deeper .gitignore', () => {
		expect.assertions(2);

		const own = patternsOf('!dist/\n', '');
		const outer = patternsOf('dist/\n', '');
		const rules = rulesFor('a', { outer, own });

		expect(rules.ignoresFile('a/dist/hook.js')).toBe(false);
		expect(rules.extend(patternsOf('dist/\n', 'a/b')).ignoresFile('a/b/dist/hook.js')).toBe(
			false,
		);
	});

	test('a deeper .gitignore overrides the one above it', () => {
		expect.assertions(2);

		const rules = rulesFor('a', { outer: patternsOf('*.log\n', ''), own: [] });

		expect(rules.ignoresFile('a/keep.log')).toBe(true);
		expect(rules.extend(patternsOf('!keep.log\n', 'a')).ignoresFile('a/keep.log')).toBe(false);
	});

	test('a plugin inside node_modules keeps its own files', () => {
		expect.assertions(2);

		const rules = rulesFor('node_modules/a', { outer: [], own: [] });

		expect(rules.ignoresFile('node_modules/a/skills/s/SKILL.md')).toBe(false);
		expect(rules.ignoresDirectory('node_modules/a/node_modules')).toBe(true);
	});

	test('a plugin that Git ignores as a whole keeps its own files', () => {
		expect.assertions(2);

		const outer = patternsOf('dist/\n*.log\n', '');
		const rules = rulesFor('dist/a', { outer, own: [] });

		expect(rules.ignoresFile('dist/a/skills/s/SKILL.md')).toBe(false);
		expect(rules.extend(patternsOf('*.tmp\n', 'dist/a')).ignoresFile('dist/a/x.tmp')).toBe(
			true,
		);
	});

	test('.ascignore applies to a plugin that Git ignores as a whole', () => {
		expect.assertions(1);

		const outer = patternsOf('dist/\n', '');
		const rules = rulesFor('dist/a', { outer, own: patternsOf('*.md\n', '') });

		expect(rules.ignoresFile('dist/a/README.md')).toBe(true);
	});
});
