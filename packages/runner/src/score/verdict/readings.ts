import type { Condition, Role, RunRecord, InterruptedRun } from '@ascendo/reporter';
import { ascending } from 'd3-array';

/**
 * The score of one Run. A Blocked Target scores 0. A Blocked Canary never received its message and has
 * no score. It is null.
 */
export type Reading = number | null;

/** A Case with what groups its Runs. */
export interface ReadCase {
	readonly id: string;
	/** The ID of its Root Case. Two Cases with the same one share replies. */
	readonly root: string;
	readonly role: Role;
}

/** A Case before its first Attempt. */
export interface ScheduledCase extends ReadCase {
	/** A Grader requirement reads the Baseline Condition for each Plugin Run. */
	readonly needsBaseline: boolean;
}

/** The Runs of one Case in the order of their Attempts. */
export interface JudgedCase extends ReadCase {
	/** A requested Run did not finish. A skipped Baseline does not interrupt a Case. */
	readonly interrupted?: true;
	readonly subject: readonly Reading[];
	/** The reference of each Attempt. The Baseline of a Canary can be missing. */
	readonly reference: readonly Reading[];
}

/** A Run as a Verdict reads it. */
export type ReadRun = CompletedRun | UnscoredRun;

type RunIdentity = Pick<RunRecord, 'case' | 'condition' | 'attempt'>;

interface CompletedRun extends RunIdentity {
	readonly status: 'completed';
	readonly score: number;
}

interface UnscoredRun extends RunIdentity, Pick<InterruptedRun, 'prerequisite'> {
	readonly status: 'blocked' | 'errored' | 'interrupted';
}

/** The Scheduler and the report both read the Runs through it. They thus see the same Verdict. */
export function judgedCases<Member extends ReadCase>(
	cases: readonly Member[],
	runs: Iterable<ReadRun>,
) {
	const byCase = runsByCase(runs);
	return Array.from(cases, member => {
		const { baseline = [], plugin = [] } = byCase.get(member.id) ?? {};
		const subject = readingsOf(member.role, plugin);
		const reference = readingsOf(member.role, baseline);
		const result = { ...member, subject, reference };
		return subject.length < plugin.length || reference.length < baseline.length
			? { ...result, interrupted: true as const }
			: result;
	});
}

type ConditionRuns = Partial<Record<Condition, ReadRun[]>>;

function runsByCase(runs: Iterable<ReadRun>) {
	const byCase = new Map<string, ConditionRuns>();
	for (const run of runs) {
		const own = byCase.getOrInsertComputed(run.case, () => ({}));
		const others = own[run.condition];
		if (typeof others === 'undefined') own[run.condition] = [run];
		else others.push(run);
	}
	return byCase;
}

/**
 * The readings of the Runs of one Case in one Condition. They end before the first Run without a
 * result. A Verdict reads the Attempts in their order. It cannot skip one.
 */
export function readingsOf(role: Role, runs: Iterable<ReadRun>) {
	const readings: Reading[] = [];
	for (const run of Array.from(runs).sort(byAttempt)) {
		switch (run.status) {
			case 'completed':
				readings.push(run.score);
				break;
			case 'blocked':
				readings.push(role === 'target' ? 0 : null);
				break;
			case 'errored':
			case 'interrupted':
				return readings;
		}
	}
	return readings;
}

function byAttempt(
	{ attempt: a }: Pick<RunIdentity, 'attempt'>,
	{ attempt: b }: Pick<RunIdentity, 'attempt'>,
) {
	return ascending(a, b);
}
