import { join } from 'node:path';

import { locationsOf, type PathMap } from '@ascendo/adapter/locations';
import { Memo } from '@ascendo/adapter/memo';
import { settledValue } from '@ascendo/adapter/settle';
import { AscendoError } from '@ascendo/core';
import type { GraderOutcome } from '@ascendo/reporter';
import type { JsonValue } from 'type-fest';
import type { z } from 'zod';

import {
	type PlannedCheck,
	type PlannedJudge,
	type PlannedScore,
	type ScorePlan,
	scrubJudgement,
	scrubScore,
	tally,
	type JudgeSession,
	type Score,
	type StoredJudgement,
} from '#grading/index.ts';
import { nameOf, sessionPathsOf } from '#run/conversation/homes.ts';
import type { Invocation } from '#run/invocation.ts';
import { Redaction } from '#run/privacy.ts';
import { type StoredEntry, type StoredEvidence, WITHHELD } from '#store/index.ts';
import type { Start } from '#suite/keys.ts';
import { longestJudge } from '#suite/plan.ts';

import {
	caseGrades,
	CheckEvidence,
	SessionEvidence,
	castJudge,
	checkGrader,
	GraderError,
	prepareJudge,
	type GradedRun,
	type PreparedJudge,
} from './index.ts';

export class UnrecoverableScoreError extends AscendoError {
	override readonly name = 'UnrecoverableScoreError';
	readonly session: string;

	constructor(session: string) {
		super(
			`Cannot compute a missing score of Session \`${session}\` without its Evidence. Run \`asc run full --refresh all\` for the affected Case.`,
		);
		this.session = session;
	}
}

/** A stored session with what grades it. The caller holds the lock of its chain. */
interface GradeInput {
	readonly invocation: Invocation;
	readonly scores: ScorePlan;
	/** The Sessions and Votes that wait for these grades. */
	readonly downstream: number;
	readonly entry: StoredEntry;
	readonly start: Start;
	readonly run: GradedRun;
}

/** The grades of one Session with the Votes behind them. */
export interface SessionGrades {
	readonly graders: readonly GraderOutcome[];
	readonly judgeSessions: readonly JudgeSession[];
	readonly judgeVersions: readonly string[];
}

/** Where the value of a planned score comes from. */
type Source<Value> = StoredValue<Value> | FreshGrade;

interface StoredValue<Value> {
	readonly kind: 'stored';
	readonly value: Value;
}

interface FreshGrade {
	readonly kind: 'fresh';
	/** What the Grader reads. */
	readonly evidence: StoredEvidence;
}

interface Found<Plan, Value> {
	readonly plan: Plan;
	readonly source: Source<Value>;
}

type FoundCheck = Found<PlannedCheck, Score>;
type FoundJudge = Found<PlannedJudge, StoredJudgement>;

interface FoundScores {
	readonly checks: readonly FoundCheck[];
	readonly judges: readonly FoundJudge[];
}

/** The Graders with a fresh grade share the reader of its Evidence. */
type OpenEvidence = Memo<StoredEvidence, SessionEvidence>;

/**
 * Grades one Session. Each judge and each `.ts` grader has a score of its own so that editing one
 * grader or one rubric grades with no other one again.
 */
export class SessionGrader {
	readonly #input: GradeInput;
	#redaction?: Redaction;

	constructor(input: GradeInput) {
		this.#input = input;
	}

	async grade() {
		const { invocation, scores, downstream, start } = this.#input;
		const [checks, judges] = await Promise.all([
			Promise.all(
				scores.checks.map(async check => ({
					plan: check,
					source: await this.#find(check),
				})),
			),
			Promise.all(
				scores.judges.map(async judge => ({
					plan: judge,
					source: await this.#find(judge),
				})),
			),
		]);
		const found = { checks, judges };
		const votes = judges.some(({ source }) => source.kind === 'fresh');
		if (!votes || start.world.length === 0) return await this.#evaluate(found, votes);

		const steps = longestJudge(
			judges.values().map(({ plan }) => plan.judge),
			invocation.voteOrder,
		);
		return await invocation.databaseGrades.run(
			downstream + steps,
			invocation.signal,
			async () => await this.#evaluate(found, votes),
		);
	}

	async #find<Value>(score: PlannedScore<Value>): Promise<Source<Value>> {
		const { invocation, entry, start } = this.#input;
		const value = await score.read(entry, invocation.restoreScore);
		if (typeof value !== 'undefined') return { kind: 'stored', value };

		// The selection counted on a listed score. Its file can be unreadable.
		const evidence = score.evidenceOf(entry, start.earlier);
		if (typeof evidence === 'undefined') throw new UnrecoverableScoreError(entry.id);
		return { kind: 'fresh', evidence };
	}

	async #evaluate({ checks, judges }: FoundScores, votes: boolean) {
		const { invocation, start } = this.#input;
		await using resources = new AsyncDisposableStack();
		const sessions: OpenEvidence = new Memo(evidence =>
			resources.use(new SessionEvidence({ invocation, start, evidence }, votes)),
		);
		const sharesTrace = checks.some(
			({ plan: { named }, source }) =>
				source.kind === 'fresh' &&
				named.grader.check.sources.some(({ kind }) => kind === 'trace'),
		);
		const [judging, checking] = await Promise.allSettled([
			this.#judge(judges, sessions, sharesTrace),
			this.#check(checks, sessions),
		]);
		const { values: checked, errors: checkErrors } = settledValue(checking);
		const { values: judged, errors: judgeErrors } = settledValue(judging);
		throwFailures([...checkErrors, ...judgeErrors]);
		return {
			graders: caseGrades([...checked, ...judged.map(({ outcome }) => outcome)]),
			judgeSessions: judged.flatMap(({ sessions }) => sessions),
			judgeVersions: judged.map(({ version }) => version),
		} satisfies SessionGrades;
	}

	async #judge(judges: readonly FoundJudge[], sessions: OpenEvidence, sharesTrace: boolean) {
		const { invocation, entry } = this.#input;
		await using resources = new AsyncDisposableStack();
		const prepared = new Memo(
			async (evidence: StoredEvidence) =>
				await prepareJudge(resources, {
					sandbox: invocation.sandbox,
					paths: judgePathsOf(invocation.judges, entry.id),
					evidence: sessions.get(evidence),
					shared: sharesTrace,
				}),
		);
		return await collectGrades(
			judges.map(async ({ plan, source }) => {
				const { verdicts, sessions, version } =
					source.kind === 'stored'
						? source.value
						: await this.#vote(plan, source.evidence, prepared);
				return {
					outcome: {
						kind: 'judge' as const,
						id: plan.judge.id,
						settings: plan.judge.frontMatter,
						score: tally(verdicts),
						votes: verdicts,
						reused: source.kind === 'stored',
					},
					sessions,
					version,
				};
			}),
		);
	}

	/** The first Vote that gets a slot prepares the Judge. */
	async #vote(
		{ digest, ballot, schema }: PlannedJudge,
		evidence: StoredEvidence,
		prepared: Memo<StoredEvidence, Promise<PreparedJudge>>,
	) {
		const { invocation, downstream, entry, run } = this.#input;
		const { scheduler, versions, sandbox, signal, store, voteOrder } = invocation;
		const cast = await castJudge(
			run,
			{
				voteOrder,
				slot: async (remaining, vote) =>
					await scheduler.run(downstream + remaining, signal, vote),
				prepare: async () => await prepared.get(evidence),
				sandbox,
				signal,
			},
			{ ...ballot, logs: join(store.logsOf(entry.chain, entry.id), '+votes', digest) },
		);
		return await this.#write(
			{ digest, schema, scrub: scrubJudgement },
			{ version: versions.judge, ...cast },
			evidence,
		);
	}

	async #check(checks: readonly FoundCheck[], sessions: OpenEvidence) {
		// The connections close before the last Vote ends.
		using resources = new DisposableStack();
		const contexts = new Memo((evidence: StoredEvidence) =>
			resources.use(new CheckEvidence(sessions.get(evidence))),
		);
		return await collectGrades(
			checks.map(async check => await this.#checkGrade(check, contexts)),
		);
	}

	async #checkGrade({ plan, source }: FoundCheck, contexts: Memo<StoredEvidence, CheckEvidence>) {
		const {
			named: { id, grader },
		} = plan;
		const reused = source.kind === 'stored';
		const score = reused ? source.value : await this.#runCheck(plan, source.evidence, contexts);
		return { kind: 'check' as const, id, settings: grader, ...score, reused };
	}

	async #runCheck(
		{ named, digest, schema }: PlannedCheck,
		evidence: StoredEvidence,
		contexts: Memo<StoredEvidence, CheckEvidence>,
	) {
		const score = await checkGrader(this.#input.run, contexts.get(evidence), named);
		return digest === null
			? score
			: await this.#write({ digest, schema, scrub: scrubScore }, score, evidence);
	}

	async #write<Value extends JsonValue>(
		{ digest, schema, scrub }: ScoreEntry<Value>,
		score: Value,
		evidence: StoredEvidence,
	) {
		const { invocation, entry } = this.#input;
		this.#redaction ??= redactionOf(invocation, entry);
		const value = scrub(score, this.#redaction.scrub);
		const full = `${JSON.stringify(value)}\n`;
		const shared = `${JSON.stringify(scrub(value, () => WITHHELD))}\n`;
		await invocation.store.writeScore(entry, evidence, { digest, shared, full });
		return schema.parse(JSON.parse(invocation.restoreScore(full)));
	}
}

interface ScoreEntry<Value> {
	readonly digest: string;
	readonly schema: z.ZodType<Value>;
	/** Applies the map to each text that a grader or a model wrote. */
	readonly scrub: (value: Value, map: PathMap) => Value;
}

/** Every score of one Session names the same directories. */
function redactionOf(
	{ machine: own, sandbox, judges, directory, names }: Invocation,
	{ id }: StoredEntry,
) {
	const { spell } = sandbox.judges;
	const { cwd, home, state } = judgePathsOf(judges, id);
	const locations = locationsOf({ invocation: directory, cwd, home, state }, spell, []);
	return new Redaction(locations, { ...own, spell }, names);
}

/** The votes on one session share these directories. */
function judgePathsOf(judges: string, session: string) {
	return sessionPathsOf(join(judges, nameOf(session)), '+run');
}

/** Keep each Grader failure. Cancellation and infrastructure failures propagate. */
async function collectGrades<T>(tasks: Iterable<Promise<T>>) {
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

/** A Grader that could not run correctly stops the Harness. */
function throwFailures(errors: readonly GraderError[]) {
	const [error, ...others] = errors;
	if (typeof error === 'undefined') return;
	throw others.length === 0
		? error
		: new AggregateError(errors, `${errors.length} Graders of one Run failed.`);
}
