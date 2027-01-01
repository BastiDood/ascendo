import { CONDITIONS, type Condition, type Mode, type Role } from '@ascendo/reporter';

import { schedule, type AttemptDemand, type ScheduledCase } from '#schedule/index.ts';
import { DEFAULT_MAX_RUNS, limitsOf } from '#schedule/limits.ts';
import {
	judgedCases,
	pinVerdictOf,
	baselineVerdictOf,
	type Decision,
	type ReadRun,
} from '#score/index.ts';

export type Random = () => number;

/** What one synthetic Run gives. Null for a Blocked Run. */
export interface Draw {
	readonly score: number | null;
	readonly scoreUpper?: number;
	/** The Store already had it. */
	readonly reused?: boolean;
	readonly triggered?: boolean;
}

interface Trial<Subject> {
	readonly role: Role;
	/** What the draws read of each Case. */
	readonly cases: readonly Subject[];
	/** Two Cases with the same Root Case share replies. Each Case is one by default. */
	readonly rootOf?: (subject: Subject, index: number) => string;
	readonly mode?: Mode;
	readonly maxRuns?: number;
	/** The pinned Plugin mean of a Case. */
	readonly pinOf?: (subject: Subject, index: number) => number;
	/** The Attempts start at 1. */
	readonly draw: (subject: Subject, condition: Condition, attempt: number) => Draw;
}

export interface Outcome extends TrialResult {
	/** Per-Case rates for a single binary Plugin Grader with no missing outcomes. */
	readonly reliability?: {
		readonly score: number;
		readonly mixed: number;
		readonly belowTwoThirds: number;
		readonly anyMiss: number;
	};
}

type TrialResult = Awaited<ReturnType<typeof runTrial>>;

/** Runs the schedule and the Verdict of a synthetic Role. */
export async function runTrial<Subject>({
	role,
	cases,
	rootOf = (_, index) => String(index),
	mode = 'full',
	maxRuns = DEFAULT_MAX_RUNS,
	pinOf,
	draw,
}: Trial<Subject>) {
	const limits = limitsOf(mode, maxRuns);
	let paid = 0;
	let triggers: number | undefined;
	const scheduled = cases.map((subject, index): ScheduledCase => ({
		id: String(index),
		root: rootOf(subject, index),
		role,
		needsBaseline: false,
	}));
	const runs = await schedule<ReadRun>({
		cases: scheduled,
		limits,
		conversations: CONDITIONS.map(condition => {
			const known = new Map<string, number>();
			const drawn: ReadRun[] = [];
			return { condition, cases: scheduled.map(({ id }) => id), run };

			async function run(demand: AttemptDemand) {
				for (const [id, count] of demand) {
					const subject = cases[Number(id)];
					if (typeof subject === 'undefined') throw new TypeError(`No Case \`${id}\`.`);

					const before = known.get(id) ?? 0;
					for (let attempt = before + 1; attempt <= count; ++attempt) {
						const { score, scoreUpper, reused, triggered } = draw(
							subject,
							condition,
							attempt,
						);
						if (reused !== true) ++paid;
						if (typeof triggered !== 'undefined') {
							triggers ??= 0;
							triggers += Number(triggered);
						}

						const run = { case: id, condition, attempt };
						drawn.push(
							score === null
								? { ...run, status: 'blocked' }
								: { ...run, status: 'completed', score, scoreUpper },
						);
					}
					known.set(id, count);
				}
				return await Promise.resolve(drawn);
			}
		}),
	});

	const members = judgedCases(scheduled, runs);
	return { decision: decisionOf(), members, paid, triggers };

	function decisionOf() {
		if (typeof pinOf === 'undefined') {
			return baselineVerdictOf(role, members, limits.minRuns);
		}

		const pinned = members.map(({ id, root, subject }, index) => {
			const own = cases[index];
			if (typeof own === 'undefined') throw new TypeError('A Case has no subject.');

			const mean = pinOf(own, index);
			return { id, root, role, subject, reference: subject.map(() => mean) };
		});
		return pinVerdictOf(role, pinned);
	}
}

export interface Scenario {
	readonly name: string;
	/** The false Verdict whose rate the calibration check bounds. Omit it for diagnostic scenarios. */
	readonly falseVerdict?: Decision['verdict'];
	readonly sample: (random: Random) => Promise<Readonly<Record<string, Outcome>>>;
}
