import { describe, expect, test } from 'vitest';

import { AscendoError, formatError } from './errors.ts';

describe('error formatting', () => {
	test('lists each AscendoError in the chain and only the message of an operating system cause', () => {
		expect.assertions(1);

		const cause = Object.assign(new Error("ENOENT: no such file, open 'evals/+config.ts'"), {
			syscall: 'open',
		});
		const inner = new AscendoError('evals/+config.ts is missing.', { cause });
		const outer = new AscendoError('Discovery failed.', { cause: inner });

		expect(formatError(outer)).toBe(
			[
				'Discovery failed.',
				'Caused by: evals/+config.ts is missing.',
				"Caused by: ENOENT: no such file, open 'evals/+config.ts'",
			].join('\n'),
		);
	});

	test('lists each error of an AggregateError with its own causes', () => {
		expect.assertions(1);

		const cause = new AscendoError('No verdict.');
		const errors = [
			new AscendoError('Grader `a` failed.', { cause }),
			new AscendoError('Grader `b` failed.'),
		];
		expect(formatError(new AggregateError(errors, '2 Graders failed.'))).toBe(
			[
				'2 Graders failed.',
				'- Grader `a` failed.',
				'  Caused by: No verdict.',
				'- Grader `b` failed.',
			].join('\n'),
		);
	});
});
