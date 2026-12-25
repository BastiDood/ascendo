import { join, relative } from 'node:path';

import { toPosix } from '@ascendo/adapter/paths';
import { AscendoError } from '@ascendo/core';
import type { ReportedRecording } from '@ascendo/reporter';
import { ascending } from 'd3-array';
import type { Writable } from 'type-fest';

import { captureSession, TurnRecordingError, UnusableStartError } from '#run/capture.ts';
import {
	turnChainKey,
	turnsBefore,
	worldStart,
	type LocalStart,
	type OpenStart,
	type Start,
	type TurnStart,
} from '#run/chain.ts';
import { turnKey, type Case, type Turn } from '#run/discover/index.ts';
import { gradeSession } from '#run/grading.ts';
import { nameOf, sessionPathsOf } from '#run/homes.ts';
import type { Invocation } from '#run/invocation.ts';
import { namedTriggers } from '#run/invoked.ts';
import { lockChain } from '#run/lock/index.ts';
import { votePriority, type Chain, type TurnJob } from '#run/plan/index.ts';
import { ResumeData } from '#run/resume.ts';

import { evaluateAssertions } from './assertions.ts';
import { chooseRecording } from './choice.ts';
import { reachedRecordings, type BlockedStart, type ReachedStart } from './reached.ts';
import { firstStart, Recordings, recordingsBelow, turnStart } from './starts.ts';

interface CheckedRecording {
	readonly assertion: RecordingAssertion;
	/** The cases that the assertion blocks. */
	readonly blocked: Set<string>;
}

interface ChosenStart {
	readonly start: Start | BlockedStart;
	/** Stored sessions below another recording hold. This machine cannot score them. */
	readonly unscored: boolean;
}

/**
 * The recorded turns that the cases of an invocation continue. Sessions that continue different
 * recordings never mix. They started from different replies. Each case thus has one recording
 * for each condition. A recording of another machine serves only the sessions that are already
 * stored below it. A case that needs another session then moves to a recording of this machine
 * and runs all of its sessions again.
 */
export class Turns {
	readonly #invocation: Invocation;
	readonly #recordings: Recordings;
	readonly #resumes = new Map<string, Promise<ResumeData | undefined>>();
	readonly #local = new Map<TurnJob<Turn>, Promise<LocalStart | BlockedStart>>();
	readonly #chosen = new Map<Chain<Case>, Promise<ChosenStart>>();
	readonly #checks = new Map<string, Promise<CheckedRecording | null>>();

	constructor(invocation: Invocation) {
		this.#invocation = invocation;
		this.#recordings = new Recordings(invocation);
	}

	/** The start of every session of the chain. `runs` is the number that the chain needs. */
	async startOf(chain: Chain<Case>, runs: number) {
		return await this.#chosen.getOrInsertComputed(chain, async () => {
			const { start, unscored } = await this.#choose(chain, runs);
			return { start: await this.#guard(start, chain.case.id), unscored };
		});
	}

	async #choose(chain: Chain<Case>, needed: number) {
		const { starts } = this.#invocation;
		const { case: evalCase, turn } = chain;
		if (typeof turn === 'undefined') {
			return { start: worldStart(starts, evalCase, evalCase.world), unscored: false };
		}

		const stored = await this.#stored(chain, turn);
		const candidates = await Promise.all(
			stored.map(async ({ start, runs, unscored }) => {
				const open = await this.#localOf([start]);
				return { start, runs, unscored, local: typeof open !== 'undefined' };
			}),
		);
		const best = chooseRecording(needed, candidates);
		return {
			start: typeof best === 'undefined' ? await this.#localStart(turn) : best.start,
			unscored:
				(typeof best === 'undefined' || best.runs === 0) &&
				candidates.some(({ unscored }) => unscored),
		};
	}

	async #stored(chain: Chain<Case>, turn: TurnJob<Turn>) {
		return this.#invocation.refreshConditions.includes(chain.condition)
			? []
			: await this.#recordings.below(chain, turn);
	}

	/** A new Session needs local Resume Data only for a Recording. */
	async openStart(start: Start) {
		if (start.kind === 'world') return start;

		const local = await this.#localOf([start]);
		if (typeof local === 'undefined') throw new UnusableStartError(start, false);
		return local;
	}

	/**
	 * Moves the chain to a recording that this machine can continue. The provider dropped the
	 * reasoning of a lost one. It then drops that of every turn before it too.
	 */
	async moveOn(chain: Chain<Case>, { start, lost }: UnusableStartError) {
		if (lost) await this.#lose(start);

		const last = await this.#chosen.get(chain);
		const next = this.#nextStart(start.job, chain.case.id, last?.unscored ?? false);
		this.#chosen.set(chain, next);
		await next;
	}

	async #nextStart(turn: TurnJob<Turn>, evalCase: string, unscored: boolean) {
		return { start: await this.#guard(await this.#localStart(turn), evalCase), unscored };
	}

	/** Every case that needs a new session shares one recording of this machine. */
	// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- a turn continues the turn before it
	async #localStart(job: TurnJob<Turn>): Promise<LocalStart | BlockedStart> {
		const pending = this.#local.getOrInsertComputed(job, async () => {
			const local = await this.#storedLocal(job);
			return typeof local === 'undefined' ? await this.#record(job) : local;
		});
		const start = await pending;
		if (start.kind === 'blocked' || !start.resume.lost) return start;

		// A lost recording gives way to a new one, which another case can already have asked for.
		if (this.#local.get(job) === pending) this.#local.delete(job);
		return await this.#localStart(job);
	}

	async #record(job: TurnJob<Turn>): Promise<LocalStart | BlockedStart> {
		const origin = await this.#originOf(job);
		if (origin.kind === 'blocked') return origin;

		try {
			return await this.#recordFrom(job, origin);
		} catch (error) {
			if (error instanceof TurnRecordingError) {
				throw new AscendoError(
					`Turn \`${turnKey(job.turn)}\` failed in the \`${job.condition}\` Condition.`,
					{ cause: error },
				);
			}
			if (!(error instanceof UnusableStartError)) throw error;

			// A lost parent gives way to a new one.
			await this.#lose(error.start);
			return await this.#record(job);
		}
	}

	async #originOf({ turn, parent }: TurnJob<Turn>) {
		return typeof parent === 'undefined'
			? firstStart(this.#invocation, turn)
			: await this.#guard(await this.#localStart(parent));
	}

	async #storedLocal(job: TurnJob<Turn>) {
		if (this.#invocation.refreshConditions.includes(job.condition)) return;

		return await this.#localOf(await this.#recordings.of(job));
	}

	async #recordFrom(job: TurnJob<Turn>, origin: OpenStart): Promise<LocalStart> {
		const { store, signal, scheduler, agents, refreshConditions } = this.#invocation;
		const { turn, condition, priority } = job;
		const key = turnChainKey(this.#invocation, job, origin);
		using _ = await lockChain(store.lockOf(key), signal);
		if (refreshConditions.includes(condition)) {
			await store.prune(key, await store.load(key), () => false);
		} else {
			// Another invocation can have recorded the turn while this one waited.
			const entries = await recordingsBelow(this.#invocation, job, origin);
			const local = await this.#localOf(entries.map(turnStart.bind(null, job, origin)));
			if (typeof local !== 'undefined') return local;
		}

		const entry = await scheduler.run(
			priority,
			signal,
			async () =>
				await captureSession(this.#invocation, {
					chain: key,
					kind: 'recording',
					condition,
					start: origin,
					prompt: turn.prompt,
					overrides: turn.overrides,
					plugins: turn.plugins,
					paths: sessionPathsOf(join(agents, nameOf(key)), '+workspace'),
				}),
		);
		const start = turnStart(job, origin, entry);
		// Nothing opened the data of a new session before.
		const resume = await this.#resumeOf(start, true);
		if (typeof resume === 'undefined') {
			throw new TypeError(`The new recording \`${entry.id}\` has no resume data.`);
		}
		return { ...start, resume };
	}

	/** The first recording that this machine can continue. */
	async #localOf(starts: Iterable<TurnStart>) {
		for (const start of starts) {
			// oxlint-disable-next-line no-await-in-loop -- the first match ends the search
			const resume = await this.#resumeOf(start);
			if (typeof resume !== 'undefined' && !resume.lost) {
				return { ...start, resume } satisfies LocalStart;
			}
		}
	}

	async #lose(start: Start) {
		for (const own of turnsBefore(start)) {
			// oxlint-disable-next-line no-await-in-loop -- few turns, whose files nothing else changes
			const resume = await this.#resumeOf(own);
			// oxlint-disable-next-line no-await-in-loop -- as above
			await resume?.lose();
		}
	}

	/** Every chain that continues the recording learns from one object that its reasoning is lost. */
	async #resumeOf({ entry: { id }, world }: TurnStart, fresh = false) {
		const { store, directory, versions } = this.#invocation;
		return await this.#resumes.getOrInsertComputed(
			id,
			async () =>
				await ResumeData.open(store.recordingOf(id), {
					invocation: directory,
					version: versions.run,
					servers: world.map(({ server }) => server.id),
					fresh,
				}),
		);
	}

	/** Checks the recordings before the case from the first turn on. */
	async #guard<Own extends Start>(start: Own | BlockedStart, evalCase?: string) {
		if (start.kind === 'blocked') {
			if (typeof evalCase === 'string') {
				const check = await this.#checks.get(start.recording.entry.id);
				check?.blocked.add(evalCase);
			}
			return start;
		}

		for (const recording of turnsBefore(start).toArray().reverse()) {
			// oxlint-disable-next-line no-await-in-loop -- a failed turn blocks the turns after it
			const check = await this.#check(recording);
			if (check === null || check.assertion.valid) continue;

			if (typeof evalCase === 'string') check.blocked.add(evalCase);
			return { kind: 'blocked', recording } satisfies BlockedStart;
		}
		return start;
	}

	async #check(start: TurnStart) {
		return await this.#checks.getOrInsertComputed(start.entry.id, async () => {
			const { graders, judges } = start.job.turn;
			return graders.length + judges.length === 0
				? null
				: { assertion: await this.#assert(start), blocked: new Set<string>() };
		});
	}

	async #assert(start: TurnStart) {
		const { store, signal } = this.#invocation;
		using _ = await lockChain(store.lockOf(start.entry.chain), signal);
		return await assertRecording(this.#invocation, start);
	}

	/** Every recording that a case reached. `opened` holds the runs of each chain that count. */
	async recordings(opened: ReadonlyMap<Chain<Case>, { readonly start: Start }>) {
		const starts = await Promise.all(
			this.#chosen.entries().map(async ([chain, pending]) => {
				const [chosen] = await Promise.allSettled([pending]);
				const runs = opened.get(chain);
				const reached: Writable<ReachedStart> = { opened: runs?.start };
				if (chosen.status === 'fulfilled') reached.chosen = chosen.value.start;
				return reached;
			}),
		);
		const recordings = await Promise.all(
			reachedRecordings(starts).map(async recording => await this.#describe(recording)),
		);
		return recordings.sort(compareRecordings);
	}

	async #describe({ entry, job: { turn, condition }, origin }: TurnStart) {
		const { root, settings, plugins } = this.#invocation;
		const { session, triggers, pessimized, disclosed } = entry.session;
		const [check] = await Promise.allSettled([this.#checks.get(entry.id)]);
		let checks: ReportedRecording['checks'] = [];
		let blocked: string[] = [];
		const checked = check.status === 'fulfilled' ? check.value : null;
		if (checked !== null && typeof checked !== 'undefined') {
			const { assertion, blocked: cases } = checked;
			({ checks } = assertion);
			blocked = cases.values().toArray().sort(ascending);
		}

		const recording: Writable<ReportedRecording> = {
			id: entry.id,
			turn: turnKey(turn),
			condition,
			triggers: namedTriggers(
				settings.run.harness,
				plugins,
				triggers,
				turn.triggers.expected,
			),
			checks,
			blocked,
			session,
			pessimized,
			disclosed,
			directory: toPosix(relative(root, entry.directory)),
		};
		if (origin.kind === 'turn') recording.continues = origin.entry.id;
		return recording;
	}
}

/** The order of recordings by turn, condition, and ID. */
function compareRecordings(
	{ turn: a, condition: x, id: first }: ReportedRecording,
	{ turn: b, condition: y, id: second }: ReportedRecording,
) {
	if (a !== b) return ascending(a, b);
	return x === y ? ascending(first, second) : ascending(x, y);
}

type RecordingAssertion = Awaited<ReturnType<typeof assertRecording>>;

async function assertRecording(invocation: Invocation, { job, entry, origin }: TurnStart) {
	const { turn, condition, judgeSteps } = job;
	const { graders, errors } = await gradeSession({
		invocation,
		job: {
			subject: turn,
			voteOrder: invocation.voteOrder,
			recording: job,
			gradePriority: votePriority(job, { steps: judgeSteps }),
		},
		entry,
		start: origin,
		run: { case: turnKey(turn), condition, attempt: 1 },
	});
	return evaluateAssertions(graders, errors);
}
