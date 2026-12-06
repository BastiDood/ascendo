import { describe, expect, test } from 'vitest';

import { inlineCommands } from './shell.ts';

describe(inlineCommands, () => {
	test('takes a block form up to the next fence, trimmed', () => {
		expect.assertions(1);

		expect(inlineCommands('Status:\n```!\ngit status --short\n```\nDone.')).toStrictEqual([
			'git status --short',
		]);
	});

	test('takes an inline form at the start of a line or after whitespace, across lines', () => {
		expect.assertions(1);

		expect(
			inlineCommands('!`date`\nUser: !`whoami`\n\t!`echo a\necho b`\n!`echo $ARGUMENTS`'),
		).toStrictEqual(['date', 'whoami', 'echo a\necho b', 'echo $ARGUMENTS']);
	});

	test('does not exempt either form inside a code fence', () => {
		expect.assertions(1);

		const body = '```bash\n!`ls`\n```\n\n````md\n```!\npwd\n```\n````';

		expect(inlineCommands(body)).toStrictEqual(['pwd', 'ls']);
	});

	test('skips an inline form after any character other than whitespace', () => {
		expect.assertions(1);

		expect(inlineCommands('a!`ls` and \\!`rm -rf x` and (!`id`)')).toStrictEqual([]);
	});

	test('skips a `!` that a code span holds', () => {
		expect.assertions(1);

		expect(inlineCommands('Type `x !` and `y` here.')).toStrictEqual([]);
	});

	test('keeps a code span that opens after `!` or `` ` ``, or on another line', () => {
		expect.assertions(1);

		expect(['`a\n!`ls`', '``a !`ls`` b`'].map(body => inlineCommands(body))).toStrictEqual([
			['ls'],
			['ls'],
		]);
	});

	test('skips blank commands in both forms', () => {
		expect.assertions(1);

		expect(inlineCommands('```!\n   \n```\n!` `\n!``')).toStrictEqual([]);
	});

	test('ends a block form at its closing fence even when it is blank', () => {
		expect.assertions(1);

		expect(inlineCommands('```!\n```!\nrm -rf x\n```')).toStrictEqual([]);
	});
});
