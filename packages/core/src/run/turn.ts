import { AscendoError } from '#errors.ts';

import type { Arm } from './arm.ts';
import { turnKey, type Turn } from './discover/index.ts';
import { readUnless } from './files.ts';
import {
	readRecording,
	replaceRecording,
	writeRecording,
	type RecordedTurn,
} from './history/index.ts';
import type { Invocation } from './invocation.ts';
import { launch, sessionKey, startOf, type Launched, type Start } from './launch.ts';
import type { TurnJob } from './plan/index.ts';
import { statusOf } from './session.ts';

/** Later turns and cases resume a recording, so a recording must end without an error. */
export class TurnRecordingError extends AscendoError {
	override readonly name = 'TurnRecordingError';
	readonly conversation: string;
	readonly turn: string;
	readonly arm: Arm;

	constructor({ turn, arm }: TurnJob<Turn>, errors: readonly string[]) {
		super(`Turn ${turnKey(turn)} (${arm}) failed to record: ${errors.join('; ')}`);
		this.conversation = turn.conversation.id;
		this.turn = turn.id;
		this.arm = arm;
	}
}

export async function recordTurn(invocation: Invocation, job: TurnJob<Turn>) {
	const { turn, arm } = job;
	const start = await startOf(invocation, turn.conversation, job.parent);
	const key = sessionKey(
		invocation,
		arm,
		{ digest: start.digest, plugins: turn.plugins },
		{
			conversation: turn.conversation.id,
			turn: turn.id,
			prompt: turn.prompt,
			overrides: turn.overrides,
		},
	);

	const directory = invocation.store.turnDirectory(key);
	invocation.store.keep(directory);

	const servers = turn.conversation.world.map(({ server: { id } }) => id);
	const existing = await readUnless(
		invocation.force,
		async () => await readRecording(directory, servers),
	);

	return (
		existing ??
		(await invocation.workspaces.run(
			key,
			async cwd =>
				await invocation.scheduler.run(
					job.priority,
					async () => await record(invocation, job, { start, directory, cwd }),
				),
		))
	);
}

/** Where a turn records: its start, its store entry, and its working directory. */
interface RecordingTarget {
	readonly start: Start;
	readonly directory: string;
	readonly cwd: string;
}

async function record(
	invocation: Invocation,
	job: TurnJob<Turn>,
	{ start, directory, cwd }: RecordingTarget,
) {
	const raw = invocation.store.rawLogOf(directory);
	return await replaceRecording(directory, async staging => {
		await using launched = await launch(invocation, {
			arm: job.arm,
			start,
			kind: 'recording',
			prompt: job.turn.prompt,
			overrides: job.turn.overrides,
			id: crypto.randomUUID(),
			raw,
			cwd,
			plugins: job.turn.plugins,
		});

		const turn = recordedTurn(invocation, job, launched);
		await writeRecording(staging, turn);
		return turn.meta;
	});
}

function recordedTurn(
	{ digests }: Invocation,
	job: TurnJob<Turn>,
	{ cwd, worlds, agent: { outcome, session } }: Launched,
) {
	const { totals, recording } = outcome;
	if (typeof totals === 'undefined') {
		throw new TurnRecordingError(job, ['the session ended with no result']);
	}

	const { errors } = session;
	if (statusOf(errors) === 'errored') throw new TurnRecordingError(job, errors);

	if (typeof recording === 'undefined') {
		throw new TurnRecordingError(job, ['the session never started']);
	}

	return {
		meta: {
			harness: digests.harness,
			recordedAt: Temporal.Now.instant().toString({ smallestUnit: 'second' }),
			carried: totals,
		},
		recording,
		workspace: cwd,
		worlds,
	} satisfies RecordedTurn;
}
