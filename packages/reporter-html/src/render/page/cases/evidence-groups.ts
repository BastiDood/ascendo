import type { Finding, GraderOutcome, RunRecord } from '@ascendo/reporter';

/** Unavailable Attempts are a subset of incomplete Attempts. Show each Attempt once. */
export function* evidenceGroups<T extends Pick<RunRecord, 'attempt'>>(
	runs: readonly T[],
	{ misses, incomplete, unavailable }: Pick<Finding, 'misses' | 'incomplete' | 'unavailable'>,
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
export function attemptDetails(attempts: readonly AttemptGrades[], grader: string) {
	const runs = attempts.map(({ attempt, status, graders }) => ({
		attempt,
		status,
		grade: graders?.find(({ id }) => id === grader),
	}));

	const [first, ...rest] = runs;
	if (typeof first !== 'undefined' && first.grade?.kind === 'check') {
		const { status, grade } = first;
		if (
			rest.every(
				run =>
					run.status === status &&
					run.grade?.kind === 'check' &&
					run.grade.value === grade.value &&
					run.grade.rationale === grade.rationale,
			)
		) {
			return [{ attempts: runs.map(({ attempt }) => attempt), status, grade }];
		}
	}

	return runs.map(({ attempt, status, grade }) => ({ attempts: [attempt], status, grade }));
}
