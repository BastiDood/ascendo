import { AscendoError } from '#errors.ts';

import type { Condition } from './condition.ts';
import { turnKey, type Turn } from './discover/index.ts';
import { chooseGeneration, digestObserved, type Generation } from './generation.ts';
import {
	locationsOf,
	openRecording,
	replaceRecording,
	scrub,
	writeRecording,
	type Locations,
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
import { observeSession, type Pessimization } from './observe/index.ts';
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
 * A recording is a fixed start, which no tally counts, so it needs no minimum of attempts.
 */
export async function recordTurn(invocation: Invocation, job: TurnJob<Turn>) {
	const { turn, condition } = job;
	const { store, force, digests } = invocation;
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

	const stored = await store.turnGenerations(chain);
	const { number } = chooseGeneration(stored, { force, minimum: 0, digests });
	const generation = { chain, number } satisfies Generation;
	if (force) await store.markForcedTurn(generation);
	const key = sessionKey(generation);

	const directory = store.turnDirectory(generation);
	const servers = turn.conversation.world.map(({ server: { id } }) => id);
	const chosen = stored.find(({ number }) => number === generation.number);
	const existing = await openRecording(directory, chosen?.meta, servers);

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

		const turn = recordedTurn(job, launched, invocation);
		await writeRecording(staging, turn);
		return turn.meta;
	});
}

function recordedTurn(
	job: TurnJob<Turn>,
	{
		home,
		cwd,
		worlds,
		versions,
		plugins,
		agent: {
			outcome: { totals, recording, observed },
			session: { errors },
		},
	}: Launched,
	{ digests, sandbox }: Pick<Invocation, 'digests' | 'sandbox'>,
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
			observed: digestObserved(seen, digests),
			pessimized: scrubbedCalls(
				seen.pessimized,
				locationsOf({ cwd, home }, plugins, sandbox.sessions.spell),
			),
		},
		recording,
		workspace: cwd,
		worlds,
	} satisfies RecordedTurn;
}

/** The calls name the paths of the recording session. The store keeps placeholders in their place. */
function scrubbedCalls(pessimized: readonly Pessimization[], locations: Locations) {
	const scrubbed: Pessimization[] = [];
	for (const pessimization of pessimized) {
		const { call } = pessimization;
		scrubbed.push(
			typeof call === 'undefined'
				? pessimization
				: { ...pessimization, call: scrub(call, locations) },
		);
	}
	return scrubbed;
}
