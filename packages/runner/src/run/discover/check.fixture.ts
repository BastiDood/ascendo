import type { Grader } from '@ascendo/core';

import { GraderModule, parseSuiteFile } from './parse.ts';

/** Exercise the same Suite boundary as a discovered Code Grader. */
export function discoveredCheck(check: Grader['check']) {
	const { default: grader } = parseSuiteFile('check.ts', () =>
		GraderModule.parse({ default: { check } }),
	);
	return grader.check;
}
