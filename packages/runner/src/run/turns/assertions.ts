import type { Report } from '@ascendo/reporter';

import type { GradeResult, GraderError } from '#run/grade/index.ts';

type Check = NonNullable<Report['turnAssertions']>[number]['checks'][number];

export function evaluateAssertions(
	graders: readonly GradeResult[],
	errors: readonly Pick<GraderError, 'grader'>[],
) {
	const checks: Check[] = [];
	for (const outcome of graders) {
		const decision = outcome.score === 1 ? 'PASS' : 'FAIL';
		const check: Check = {
			id: outcome.id,
			result: outcome.kind === 'check' && outcome.value === null ? 'UNAVAILABLE' : decision,
		};
		if (outcome.kind === 'judge') check.votes = outcome.votes;
		else if (typeof outcome.rationale === 'string') check.rationale = outcome.rationale;
		checks.push(check);
	}

	for (const { grader } of errors) {
		checks.push({
			id: grader,
			result: 'ERROR',
			rationale: 'The Grader could not evaluate this Recording.',
		});
	}
	checks.sort(({ id: a }, { id: b }) => a.localeCompare(b));
	return { checks, valid: checks.every(({ result }) => result === 'PASS') };
}
