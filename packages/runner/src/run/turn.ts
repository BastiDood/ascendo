import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import { AscendoError } from '@ascendo/core';

import type { Condition } from './condition.ts';
import { ownOverrides, turnKey, type Turn } from './discover/index.ts';
import { writeEvidence } from './evidence.ts';
import { chooseGeneration, digestObserved, type Generation } from './generation.ts';
import {
	copyRecording,
	openRecording,
	replaceRecording,
	locationsOf,
	scrubbedCauses,
	writeRecording,
	type RecordedTurn,
	type Locations,
} from './history/index.ts';
import type { SessionPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import {
	chainKey,
	launch,
	sessionKey,
	startAfter,
	worldStart,
	type Launched,
	type Start,
} from './launch.ts';
import { lockChain } from './lock/index.ts';
import { observeSession } from './observe/index.ts';
import type { TurnJob } from './plan/index.ts';
import { statusOf } from './session.ts';

/** Later turns and cases resume a recording. A recording must thus end without an error. */
export class TurnRecordingError extends AscendoError {
	override readonly name = 'TurnRecordingError';
	readonly conversation: string;
	readonly turn: string;
	readonly condition: Condition;

	constructor({ turn, condition }: TurnJob<Turn>, errors: readonly string[]) {
		super(`Turn ${turnKey(turn)} (${condition}) failed to record: ${errors.join('; ')}`);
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
		(await invocation.homes.run(
			key,
			async paths =>
				await invocation.scheduler.run(
					job.priority,
					async () => await record(invocation, job, { start, directory, paths }),
				),
		));
	return await copyRecording(recording, join(invocation.recordingCopies, crypto.randomUUID()));
}

/** The chain key of the recordings of a turn in a condition from `start`. */
export function turnChainKey(
	invocation: Pick<Invocation, 'settings' | 'servers' | 'plugins'>,
	{ turn, condition }: Pick<TurnJob<Turn>, 'turn' | 'condition'>,
	{ digest, world }: Pick<Start, 'digest' | 'world'>,
) {
	return chainKey(
		invocation,
		condition,
		{ digest, world, plugins: turn.plugins },
		{
			recordingFormat: 3,
			conversation: turn.conversation.id,
			turn: turn.id,
			prompt: turn.prompt,
			overrides: ownOverrides(turn.overrides, invocation.settings.run.harness),
		},
	);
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
		await using launched = await launch(invocation, {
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
		await settleAll([writeRecording(staging, turn), writeEvidence(staging, agent, locations)]);
		return turn.meta;
	});
}

function recordedTurn(
	job: TurnJob<Turn>,
	{
		cwd,
		worlds,
		versions,
		plugins,
		agent: {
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
