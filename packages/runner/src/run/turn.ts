import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import { AscendoError } from '@ascendo/core';

import { finishAssertions, type AssertionResult } from './assertions.ts';
import { turnChainKey, sessionKey, startAfter, worldStart, type Start } from './chain.ts';
import type { Condition } from './condition.ts';
import { digestSnapshot, digestValue } from './digest/index.ts';
import { turnKey, type Turn } from './discover/index.ts';
import { GRADING_FILES } from './evidence-files.ts';
import { writeEvidence } from './evidence.ts';
import { chooseGeneration, digestObserved, type Generation } from './generation.ts';
import { gradeSession } from './grading.ts';
import {
	copyRecording,
	openRecording,
	replaceRecording,
	locationsOf,
	scrubbedCauses,
	writeRecording,
	type Recording,
	type RecordedTurn,
	type Locations,
} from './history/index.ts';
import { nameOf, sessionPathsOf, type SessionPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import { launch, type Launched } from './launch.ts';
import { lockChain } from './lock/index.ts';
import { observeSession } from './observe/index.ts';
import type { TurnJob } from './plan/index.ts';
import { statusOf } from './session.ts';
import { workspaceOf } from './snapshot.ts';
import { writeMessages } from './store.ts';

/** Later turns and cases resume a recording. A recording must thus end without an error. */
export class TurnRecordingError extends AscendoError {
	override readonly name = 'TurnRecordingError';
	readonly conversation: string;
	readonly turn: string;
	readonly condition: Condition;

	constructor({ turn, condition }: TurnJob<Turn>, errors: readonly string[]) {
		super(
			`Turn \`${turnKey(turn)}\` (\`${condition}\`) failed to record: ${errors.join('; ')}`,
		);
		this.conversation = turn.conversation.id;
		this.turn = turn.id;
		this.condition = condition;
	}
}

/**
 * The recording in the generation of the chain of the turn, which the turn records when the
 * generation holds none. `Invocation.recordings` memoizes it. A turn thus chooses its generation
 * once. A recording is a fixed start, which no tally counts. It thus needs no minimum of attempts.
 * The turn holds the lock of its chain from the read of its generations until it copied its
 * recording into the directory of the invocation.
 */
export async function recordTurn(invocation: Invocation, job: TurnJob<Turn>) {
	const { turn } = job;
	const { store, refreshConditions, digests } = invocation;
	const force = refreshConditions.has(job.condition);
	const start =
		typeof job.parent === 'undefined'
			? worldStart(invocation.starts, turn.conversation, turn.world)
			: startAfter(job.parent, await invocation.recordings.get(job.parent));
	const chain = turnChainKey(invocation, job, start);

	// The parent turn released its lock once it copied its recording. The turn thus holds one lock
	// at a time.
	using _ = await lockChain(store.turnChain(chain), invocation.signal);
	if (force) await store.clearTurns(chain);

	const stored = force ? [] : await store.turnGenerations(chain);
	const { number } = chooseGeneration(stored, { force, minimum: 0, digests });
	const generation = { chain, number } satisfies Generation;
	const key = sessionKey(generation);
	const directory = store.turnDirectory(generation);
	const servers = turn.world.map(({ server: { id } }) => id);
	const chosen = stored.find(({ number }) => number === generation.number);
	const existing = await openRecording(directory, servers, chosen?.meta);

	const recording =
		existing ??
		(await invocation.scheduler.run(job.priority, invocation.signal, async () => {
			const paths = sessionPathsOf(join(invocation.agents, nameOf(key)), '+workspace');
			return await record(invocation, job, { start, directory, paths });
		}));

	if (turn.graders.length + turn.judges.length > 0) {
		await validateRecording(
			invocation,
			job,
			recording,
			generation,
			typeof existing === 'undefined',
		);
	}
	return await copyRecording(recording, join(invocation.recordingCopies, crypto.randomUUID()));
}

/** Where a turn records: its start, its store entry, and its home. */
interface RecordingTarget {
	readonly start: Start;
	readonly directory: string;
	readonly paths: SessionPaths;
}

async function record(
	invocation: Invocation,
	job: TurnJob<Turn>,
	{ start, directory, paths }: RecordingTarget,
) {
	const raw = invocation.store.rawLogOf(directory);
	return await replaceRecording(invocation.store.staging, directory, async staging => {
		await using resources = new AsyncDisposableStack();
		const launched = await launch(invocation, resources, {
			condition: job.condition,
			start,
			kind: 'recording',
			prompt: job.turn.prompt,
			overrides: job.turn.overrides,
			raw,
			paths,
			plugins: job.turn.plugins,
		});

		const { cwd, home, state, plugins, agent } = launched;
		const locations = locationsOf(
			{ invocation: invocation.directory, cwd, home, state },
			plugins,
			invocation.sandbox.sessions.spell,
		);
		const turn = recordedTurn(job, launched, invocation.digests, locations);
		await settleAll([
			writeRecording(staging, turn),
			writeMessages(staging, agent.outcome.messages, locations),
			writeEvidence(staging, agent, locations),
		]);
		return turn.meta;
	});
}

function recordedTurn(
	job: TurnJob<Turn>,
	{
		cwd,
		worlds,
		ddl,
		versions,
		plugins,
		agent: {
			changes,
			outcome: { totals, recording, observed },
			handlers,
			session: { errors },
		},
	}: Launched,
	digests: Invocation['digests'],
	locations: Locations,
) {
	if (typeof totals === 'undefined') {
		throw new TurnRecordingError(job, ['the session ended with no result']);
	}

	if (statusOf(errors) === 'errored') throw new TurnRecordingError(job, errors);

	if (typeof recording === 'undefined') {
		throw new TurnRecordingError(job, ['the session never started']);
	}

	const seen = observeSession(plugins, observed);

	return {
		meta: {
			changes: [...changes],
			ddl,
			versions,
			recordedAt: Temporal.Now.instant().toString({ smallestUnit: 'second' }),
			carried: totals,
			observed: digestObserved(seen, handlers, digests),
			...scrubbedCauses(seen, locations),
		},
		recording,
		workspace: cwd,
		worlds,
	} satisfies RecordedTurn;
}

/** Check the exact Recording under its Chain lock before any descendant can resume it. */
async function validateRecording(
	invocation: Invocation,
	{ turn, condition, priority }: TurnJob<Turn>,
	{ directory, ddl, changes, digest: resume }: Recording,
	generation: Generation,
	fresh: boolean,
) {
	let key = sessionKey(generation);
	if (turn.judges.length > 0 || turn.graders.some(({ grader }) => grader.cache)) {
		const { digest } = await digestSnapshot(directory, GRADING_FILES, workspaceOf(directory));
		key = digestValue({ session: key, recording: resume, digest, changes });
	}

	const result: AssertionResult = {
		turn: turnKey(turn),
		condition,
		generation: generation.number,
		checks: [],
		blocked: [],
	};

	const { graders } = await gradeSession(
		{
			invocation,
			onAssertionError(id) {
				result.checks.push({
					id,
					result: 'ERROR',
					rationale: 'The Grader could not evaluate this Recording.',
				});
			},
			job: { subject: turn, voteOrder: invocation.voteOrder, votePriority: priority },
			directory,
			key,
			run: { case: result.turn, condition, attempt: 1 },
			fresh,
			world: turn.world,
			ddl,
		},
		changes,
	);
	invocation.assertions.push(result);
	finishAssertions(result, graders);
}
