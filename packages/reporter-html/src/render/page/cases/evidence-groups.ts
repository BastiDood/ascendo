import {
	creditOf,
	type ComparisonDecision,
	type Finding,
	type GraderOutcome,
	type RunRecord,
} from '@ascendo/reporter';

/** Unavailable Attempts are a subset of incomplete Attempts. Show each Attempt once. */
export function* evidenceGroups<T extends Pick<RunRecord, 'attempt'>>(
	{ misses, incomplete, unavailable }: Pick<Finding, 'misses' | 'incomplete' | 'unavailable'>,
	runs: Iterable<T>,
) {
	const failed = new Set(misses);
	const gaps = new Set(incomplete);
	const unknown = new Set(unavailable);
	const groups = Map.groupBy(runs, ({ attempt }) => {
		if (failed.has(attempt)) return 'Fail';
		if (unknown.has(attempt)) return 'Unavailable';
		return gaps.has(attempt) ? 'Incomplete' : 'Pass';
	});

	for (const kind of ['Pass', 'Fail', 'Unavailable', 'Incomplete'] as const) {
		const attempts = groups.get(kind);
		if (typeof attempts !== 'undefined') yield { kind, attempts };
	}
}

interface AttemptGrades {
	readonly attempt: number;
	readonly status: RunRecord['status'];
	readonly graders?: readonly GraderOutcome[];
}

/** A shared explanation applies to every listed Attempt. Keep individual Judge Votes separate. */
export function attemptDetails(grader: string, attempts: readonly AttemptGrades[]) {
	const runs = attempts.map(({ attempt, status, graders }) => ({
		attempt,
		status,
		grade: graders?.find(({ id }) => id === grader),
	}));

	const [first, ...rest] = runs;
	if (typeof first?.grade !== 'undefined' && 'value' in first.grade) {
		const { status, grade } = first;
		if (
			rest.every(
				run =>
					run.status === status &&
					run.grade?.kind === grade.kind &&
					run.grade.value === grade.value &&
					run.grade.rationale === grade.rationale,
			)
		) {
			return [{ attempts: runs.map(({ attempt }) => attempt), status, grade }];
		}
	}

	return runs.map(({ attempt, status, grade }) => ({ attempts: [attempt], status, grade }));
}

/** Only gaps in the current Plugin Evidence raise the priority of a Case. */
export function hasPluginGap(
	comparison: Extract<ComparisonDecision, { decision: 'unresolved' }>,
	runs: readonly AttemptGrades[],
	fresh: number | undefined,
) {
	switch (comparison.reason) {
		case 'incomplete-plugin':
			return true;
		case 'incomplete-baseline':
		case 'missing-pin':
		case 'unmatched-case':
		case 'missing-pinned-baseline':
		case 'missing-pinned-plugin':
			return false;
		case 'uncertain': {
			// An interruption can hide a new Attempt. Otherwise unchanged Runs cancel against the Pin.
			const held = comparison.policy !== 'minPassRateChange' && fresh === 0;
			return runs.some(({ status, graders }) => {
				if (status === 'interrupted') return true;
				if (held) return false;

				const grade = graders?.find(({ id }) => id === comparison.grader);
				// A miss is conclusive even when the Session errored.
				if (typeof grade === 'undefined') return true;

				const credit = creditOf(grade);
				return credit === null || (status !== 'completed' && credit === 1);
			});
		}
	}
}
