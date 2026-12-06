import { AscendoError } from '#errors.ts';

import type { Condition } from './condition.ts';
import { turnKey, type Turn } from './discover/index.ts';
import { chooseGeneration } from './generation.ts';
import {
	readRecording,
	replaceRecording,
	writeRecording,
	type RecordedTurn,
} from './history/index.ts';
import type { SessionPaths } from './homes.ts';
import type { Invocation } from './invocation.ts';
import {
	chainKey,
	launch,
	ownOverrides,
	sessionKey,
	startOf,
	type Launched,
	type Start,
} from './launch.ts';
import type { TurnJob } from './plan/index.ts';
import { statusOf } from './session.ts';

/** Later turns and cases resume a recording, so a recording must end without an error. */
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
 * generation holds none. `Invocation.recordings` memoizes it, so a turn chooses its generation once.
 */
export async function recordTurn(invocation: Invocation, job: TurnJob<Turn>) {
	const { turn, condition } = job;
	const { store, force } = invocation;
	const start = await startOf(invocation, turn.conversation, job.parent);
	const chain = chainKey(
		invocation,
		condition,
		{ digest: start.digest, plugins: turn.plugins },
		{
			conversation: turn.conversation.id,
			turn: turn.id,
			prompt: turn.prompt,
			overrides: ownOverrides(turn.overrides, invocation.settings.run.harness),
		},
	);

	const generation = {
		chain,
		number: chooseGeneration(await store.turnGenerations(chain), force),
	};
	const key = sessionKey(generation);

	const directory = store.turnDirectory(generation);
	const servers = turn.conversation.world.map(({ server: { id } }) => id);
	const existing = await readRecording(directory, servers);

	return (
		existing ??
		(await invocation.homes.run(
			key,
			async paths =>
				await invocation.scheduler.run(
					job.priority,
					async () => await record(invocation, job, { start, directory, paths }),
				),
		))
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
	return await replaceRecording(directory, async staging => {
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

		const turn = recordedTurn(job, launched);
		await writeRecording(staging, turn);
		return turn.meta;
	});
}

function recordedTurn(
	job: TurnJob<Turn>,
	{
		cwd,
		worlds,
		versions,
		agent: {
			outcome: { totals, recording },
			session: { errors },
		},
	}: Launched,
) {
	if (typeof totals === 'undefined') {
		throw new TurnRecordingError(job, ['the session ended with no result']);
	}

	if (statusOf(errors) === 'errored') throw new TurnRecordingError(job, errors);

	if (typeof recording === 'undefined') {
		throw new TurnRecordingError(job, ['the session never started']);
	}

	return {
		meta: {
			versions,
			recordedAt: Temporal.Now.instant().toString({ smallestUnit: 'second' }),
			carried: totals,
		},
		recording,
		workspace: cwd,
		worlds,
	} satisfies RecordedTurn;
}
