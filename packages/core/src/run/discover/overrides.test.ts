import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import { InvalidOverridesError, splitOverrides } from './parse.ts';

const CLAUDE = { id: 'claude', overrides: z.strictObject({ effort: z.string().exactOptional() }) };
const CODEX = { id: 'codex', overrides: z.strictObject({ effort: z.string().exactOptional() }) };

describe(splitOverrides, () => {
	test('takes the section of each harness out of the front matter', async () => {
		expect.assertions(1);

		const split = await splitOverrides(
			{ role: 'target', claude: { effort: 'high' } },
			[CLAUDE, CODEX],
			'+cases/a/+prompt.md',
		);

		expect(split).toStrictEqual({
			rest: { role: 'target' },
			overrides: new Map([
				['claude', { effort: 'high' }],
				['codex', {}],
			]),
		});
	});

	test('leaves the section of a harness that the suite does not run', async () => {
		expect.assertions(1);

		const split = await splitOverrides({ codex: { effort: 'high' } }, [CLAUDE], 'a.md');

		expect(split).toStrictEqual({
			rest: { codex: { effort: 'high' } },
			overrides: new Map([['claude', {}]]),
		});
	});

	test('gives an omitted constructor section empty overrides', async () => {
		expect.assertions(1);
		const { overrides } = await splitOverrides({}, [{ ...CLAUDE, id: 'constructor' }], 'a.md');
		expect(overrides.get('constructor')).toStrictEqual({});
	});

	test('rejects a section that the harness does not accept', async () => {
		expect.assertions(1);

		await expect(
			splitOverrides({ claude: { budget: 5 } }, [CLAUDE], '+cases/a/+prompt.md'),
		).rejects.toThrow(InvalidOverridesError);
	});
});
