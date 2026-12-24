import { join } from 'node:path';

import { once, settledValue } from '@ascendo/adapter/settle';
import { AscendoError, type EvidenceSource } from '@ascendo/core';
import type { JsonValue } from 'type-fest';
import type { z } from 'zod';

import { turnsBefore, type Start } from './chain.ts';
import type { Case, CodeCheck, Rubric, Turn } from './discover/index.ts';
import {
	CheckEvidence,
	SessionEvidence,
	castJudge,
	checkGrader,
	GraderError,
	prepareJudge,
	SCORE,
	scrubJudgement,
	scrubScore,
	StoredJudgement,
	tally,
	type Ballot,
	type GradedRun,
	type JudgeContext,
	type Score,
} from './grade/index.ts';
import { nameOf, sessionPathsOf } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { Redaction } from './leak.ts';
import { locationsOf, type PathMap } from './paths/index.ts';
import { votePriority, type Chain, type TurnJob } from './plan/index.ts';
import { voteSteps } from './schedule.ts';
import { sortVersions } from './stale.ts';
import { Store, type StoredEntry, WITHHELD } from './store.ts';

interface GradeJob<Subject extends Case | Turn> extends Pick<Chain<Case>, 'voteOrder'> {
	readonly recording?: TurnJob<Turn>;
	readonly gradePriority: number;
	readonly subject: Subject;
}

/** A stored session with what grades it. The caller holds the lock of its chain. */
interface GradeInput<Subject extends Case | Turn> {
	readonly invocation: Invocation;
	readonly job: GradeJob<Subject>;
	readonly entry: StoredEntry;
	readonly start: Start;
	readonly run: GradedRun;
}

interface NeededScore {
	/** Null for a Code Grader that runs on every Invocation. */
	readonly digest: string | null;
	readonly needsPriorWorkspace: boolean;
}

/** The scores of a Session and the Workspace each needs when it runs. */
export async function neededScores(
	{ codeDigests, judgeDigests }: Pick<Invocation, 'codeDigests' | 'judgeDigests'>,
	subject: Case | Turn,
) {
	const checks = codeDigests.checks.get(subject);
	const needed = await Promise.all(
		subject.graders.map(async grader => {
			const {
				cache,
				check: { sources },
			} = grader.grader;
			return {
				digest: cache ? await checks.get(grader) : null,
				needsPriorWorkspace: sources.some(source => needsPriorWorkspace(source)),
			} satisfies NeededScore;
		}),
	);
	for (const judge of subject.judges) {
		const { digest } = judgeDigests.get(judge);
		needed.push({ digest, needsPriorWorkspace: true });
	}
	return needed;
}

/**
 * Each judge and each `.ts` grader has a score of its own so that editing one grader or one
 * rubric grades with no other one again.
 */
export async function gradeSession<Subject extends Case | Turn>(input: GradeInput<Subject>) {
	const {
		invocation,
		job: { subject, gradePriority },
		start,
	} = input;
	const scores = new SessionScores(input);
	const [checks, judges] = await Promise.all([
		scores.checks(subject),
		scores.judges(subject.judges),
	]);
	const votes = judges.some(({ stored }) => typeof stored === 'undefined');
	const grade = evaluateGrades<Subject>;
	const evaluate = grade.bind(null, input, scores, votes, checks, judges);
	return votes && start.world.length > 0
		? await invocation.databaseGrades.run(gradePriority, invocation.signal, evaluate)
		: await evaluate();
}

async function evaluateGrades<Subject extends Case | Turn>(
	graded: GradeInput<Subject>,
	scores: SessionScores,
	votes: boolean,
	checks: readonly CheckPlan[],
	judges: readonly JudgePlan[],
) {
	await using evidence = new SessionEvidence(graded, votes);
	const [judging, checking] = await Promise.allSettled([
		evaluateJudges(graded, scores, evidence, checks, judges),
		evaluateChecks(graded, scores, evidence, checks),
	]);
	const { values: checked, errors: checkErrors } = settledValue(checking);
	const { values: judged, errors: judgeErrors } = settledValue(judging);

	return {
		errors: [...checkErrors, ...judgeErrors],
		graders: [...checked, ...judged.map(({ outcome }) => outcome)],
		judgeSessions: judged.flatMap(({ sessions }) => sessions),
		judgeVersions: sortVersions(new Set(judged.values().map(({ version }) => version))),
	};
}

async function evaluateJudges<Subject extends Case | Turn>(
	graded: GradeInput<Subject>,
	scores: SessionScores,
	evidence: SessionEvidence,
	checks: readonly CheckPlan[],
	judges: readonly JudgePlan[],
) {
	const { invocation, entry } = graded;
	await using resources = new AsyncDisposableStack();
	const prepare = once(async () => {
		const shared = checks.some(
			({ named, stored }) =>
				typeof stored === 'undefined' &&
				named.grader.check.sources.some(source => source.kind === 'trace'),
		);
		return await prepareJudge(
			resources,
			invocation.sandbox,
			judgePathsOf(invocation, entry),
			evidence,
			shared,
		);
	});

	return await collectGrades(
		judges.map(async judge => await judgeSession(graded, scores, prepare, judge)),
	);
}

async function evaluateChecks<Subject extends Case | Turn>(
	graded: GradeInput<Subject>,
	scores: SessionScores,
	session: SessionEvidence,
	checks: readonly CheckPlan[],
) {
	using evidence = new CheckEvidence(session);
	return await collectGrades(
		checks.map(async plan => await runCheck(graded, scores, evidence, plan)),
	);
}

/** Keep each Grader failure. Cancellation and infrastructure failures propagate. */
async function collectGrades<T>(tasks: Promise<T>[]) {
	const values: T[] = [];
	const errors: GraderError[] = [];
	const settled = await Promise.allSettled(tasks);
	for (const result of settled) {
		if (result.status === 'fulfilled') {
			values.push(result.value);
		} else {
			const error: unknown = result.reason;
			if (!(error instanceof GraderError)) throw error;
			errors.push(error);
		}
	}
	return { values, errors };
}

async function judgeSession<Subject extends Case | Turn>(
	{ invocation, job, entry, run }: GradeInput<Subject>,
	scores: SessionScores,
	prepare: JudgeContext['prepare'],
	{ judge, digest, ballot, schema, stored }: JudgePlan,
) {
	const settings: Subject['judges'][number]['frontMatter'] = judge.frontMatter;

	let value = stored;
	if (typeof value === 'undefined') {
		const { scheduler, versions, sandbox, signal, store } = invocation;
		const steps = voteSteps(ballot.votes, job.voteOrder);
		const cast = await castJudge(
			run,
			{
				voteOrder: job.voteOrder,
				slot: async (remaining, vote) =>
					await scheduler.run(
						typeof job.recording === 'undefined'
							? remaining
							: votePriority(job.recording, { steps, remaining }),
						signal,
						vote,
					),
				prepare,
				sandbox,
				signal,
			},
			judge.id,
			{ ...ballot, logs: join(store.logsOf(entry.chain, entry.id), '+votes', digest) },
		);
		value = await scores.write(
			{ digest, schema, scrub: scrubJudgement },
			{ version: versions.judge, ...cast },
		);
	}

	const { verdicts, sessions, version } = value;
	return {
		outcome: {
			kind: 'judge' as const,
			id: judge.id,
			settings,
			score: tally(verdicts),
			votes: verdicts,
			reused: typeof stored !== 'undefined',
		},
		sessions,
		version,
	};
}

async function runCheck<Subject extends Case | Turn>(
	{ run }: GradeInput<Subject>,
	scores: SessionScores,
	evidence: CheckEvidence,
	{ named, digest, stored }: CheckPlan,
) {
	const { id, grader } = named;
	const settings: Subject['graders'][number]['grader'] = grader;

	let value = stored;
	if (typeof value === 'undefined') {
		const score = await checkGrader(run, evidence, named);
		value =
			typeof digest === 'undefined'
				? score
				: await scores.write({ digest, schema: SCORE, scrub: scrubScore }, score);
	}
	return {
		kind: 'check' as const,
		id,
		settings,
		...value,
		reused: typeof stored !== 'undefined',
	};
}

interface CheckPlan {
	readonly named: CodeCheck;
	readonly digest?: string;
	readonly stored?: Score | undefined;
}

interface JudgePlan {
	readonly judge: Rubric;
	readonly digest: string;
	readonly ballot: Omit<Ballot, 'logs'>;
	readonly schema: z.ZodType<StoredJudgement>;
	readonly stored: StoredJudgement | undefined;
}

export class UnrecoverableScoreError extends AscendoError {
	override readonly name = 'UnrecoverableScoreError';
	readonly session: string;
	readonly digest: string;

	constructor(session: string, digest: string) {
		super(
			`Cannot recompute unreadable score \`${digest}\` for Session \`${session}\` without its Evidence. Run \`asc run full --refresh all\` for the affected Case.`,
		);
		this.session = session;
		this.digest = digest;
	}
}

/** Share path restoration and redaction across the scores of one Session. */
class SessionScores {
	readonly #entry;
	readonly #invocation;
	readonly #start;
	#redaction?: Redaction;

	constructor({ invocation, entry, start }: GradeInput<Case | Turn>) {
		this.#invocation = invocation;
		this.#entry = entry;
		this.#start = start;
	}

	async checks(subject: Case | Turn) {
		return await Promise.all(
			subject.graders.map(async named => {
				if (!named.grader.cache) return { named };

				const digest = await this.#invocation.codeDigests.checks.get(subject).get(named);
				const stored = await this.#read(digest, SCORE, named);
				return { named, digest, stored };
			}),
		);
	}

	async judges(judges: readonly Rubric[]) {
		return await Promise.all(
			judges.map(async judge => {
				const { digest, ballot, schema } = this.#invocation.judgeDigests.get(judge);
				const stored = await this.#read(digest, schema);
				return { judge, digest, ballot, schema, stored };
			}),
		);
	}

	async #read<Value>(digest: string, schema: z.ZodType<Value>, check?: CodeCheck) {
		if (!this.#entry.scores.has(digest)) return;

		const stored = await Store.readScore(
			this.#entry,
			digest,
			schema,
			this.#invocation.restoreScore,
		);
		if (typeof stored === 'undefined') {
			const workspace =
				typeof check === 'undefined' ||
				check.grader.check.sources.some(source => needsPriorWorkspace(source));

			if (
				typeof this.#entry.evidence === 'undefined' ||
				(workspace && !hasPriorWorkspace(this.#start))
			) {
				throw new UnrecoverableScoreError(this.#entry.id, digest);
			}
		}
		return stored;
	}

	async write<Value extends JsonValue>(
		{ digest, schema, scrub }: ScoreEntry<Value>,
		score: Value,
	) {
		const { directory, names, store } = this.#invocation;

		if (typeof this.#redaction === 'undefined') {
			const machine = {
				...this.#invocation.machine,
				spell: this.#invocation.sandbox.judges.spell,
			};
			const { cwd, home, state } = judgePathsOf(this.#invocation, this.#entry);
			const locations = locationsOf(
				{ invocation: directory, cwd, home, state },
				machine.spell,
				[],
			);
			this.#redaction = new Redaction(locations, machine, names);
		}

		const value = scrub(score, this.#redaction.scrub);
		const full = `${JSON.stringify(value)}\n`;
		const shared = `${JSON.stringify(scrub(value, () => WITHHELD))}\n`;
		await store.writeScore(this.#entry, digest, { shared, full });
		return schema.parse(JSON.parse(this.#invocation.restoreScore(full)));
	}
}

function needsPriorWorkspace({ kind }: EvidenceSource) {
	switch (kind) {
		case 'workspace':
		case 'start':
		case 'end':
			return true;
		case 'trace':
		case 'runtime':
		case 'initial':
		case 'changes':
		case 'database':
		case 'databases':
			return false;
	}
}

/**
 * Fresh grades need the Session's Evidence. Reconstructing the Workspace at the start or end
 * also needs the Evidence of every earlier Turn.
 */
export function canScore(
	{ evidence, scores }: Pick<StoredEntry, 'evidence' | 'scores'>,
	start: Start,
	needed: readonly NeededScore[],
) {
	let needsPriorWorkspace = false;
	for (const score of needed) {
		if (score.digest !== null && scores.has(score.digest)) continue;
		if (typeof evidence === 'undefined') return false;
		needsPriorWorkspace ||= score.needsPriorWorkspace;
	}

	return !needsPriorWorkspace || hasPriorWorkspace(start);
}

function hasPriorWorkspace(start: Start) {
	for (const { entry } of turnsBefore(start)) {
		if (typeof entry.evidence === 'undefined') return false;
	}
	return true;
}

/** The votes on one session share these directories. */
function judgePathsOf({ judges }: Pick<Invocation, 'judges'>, { id }: Pick<StoredEntry, 'id'>) {
	return sessionPathsOf(join(judges, nameOf(id)), '+run');
}

interface ScoreEntry<Value> {
	readonly digest: string;
	readonly schema: z.ZodType<Value>;
	/** Applies the map to each text that a grader or a model wrote. */
	readonly scrub: (value: Value, map: PathMap) => Value;
}
