import { basename, join, relative } from 'node:path';

import { describe, expect, test } from 'vitest';

import { codexHomeOf } from './index.ts';

const AGENTS = join('ascendo-a', 'codex', 'agents');

describe(codexHomeOf, () => {
	test('gives each home a `.codex` directory of its own, outside that home', () => {
		expect.assertions(3);

		const home = join(AGENTS, '0fb5');
		const codexHome = codexHomeOf(home);

		expect(relative(home, codexHome).startsWith('..')).toBe(true);
		expect(basename(codexHome)).toBe('.codex');
		expect(codexHome).not.toBe(codexHomeOf(join(AGENTS, '9a1e')));
	});
});
