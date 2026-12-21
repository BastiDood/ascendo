import { AscendoError } from '@ascendo/core';

import type { GradeResult } from './grade/index.ts';
import type { Invocation } from './invocation.ts';

export type AssertionResult = Invocation['assertions'][number];
export class InvalidRecordingError extends AscendoError {
	override readonly name = 'InvalidRecordingError';
	readonly result: AssertionResult;
	constructor(result: AssertionResult) {
		super(
			`Turn \`${result.turn}\` failed its assertions in the \`${result.condition}\` Condition.`,
		);
		this.result = result;
	}
}

/** Keep every check for the report. Only unanimous success permits continuation. */
export function finishAssertions(result: AssertionResult, graders: readonly GradeResult[]) {
	for (const outcome of graders) {
		const check: AssertionResult['checks'][number] = {
			id: outcome.id,
			result: outcome.score === 1 ? 'PASS' : 'FAIL',
		};
		if (typeof outcome.votes !== 'undefined') check.votes = outcome.votes;
		else if (typeof outcome.rationale === 'string') check.rationale = outcome.rationale;
		result.checks.push(check);
	}
	result.checks.sort(({ id: a }, { id: b }) => a.localeCompare(b));

	if (result.checks.some(({ result }) => result !== 'PASS')) {
		throw new InvalidRecordingError(result);
	}
}
