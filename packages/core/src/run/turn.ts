import { join } from 'node:path';

import { AscendoError } from '#errors.ts';

import type { Arm } from './arm.ts';
import { turnKey, type Turn } from './discover/index.ts';
import { readUnless } from './files.ts';
import { locationsOf, readRecording, recordingDirectory, writeRecording } from './history/index.ts';
import type { Invocation } from './invocation.ts';
import { launch, sessionKey, startOf, type Launched, type Start } from './launch.ts';
import type { TurnJob } from './plan/index.ts';
import { describeSession, statusOf } from './session.ts';

/** Later turns and tasks resume a recording, so a recording must end without an error. */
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
	const key = sessionKey(invocation, arm, start, {
		conversation: turn.conversation.id,
		turn: turn.id,
		prompt: turn.prompt,
		overrides: turn.overrides,
	});

	const directory = recordingDirectory({
		conversation: turn.conversation.directory,
		turn: turn.id,
		arm,
	});
	const servers = turn.conversation.world.map(({ server: { id } }) => id);
	const existing = await readUnless(
		invocation.force,
		async () => await readRecording(directory, servers, key),
	);

	return (
		existing ??
		(await invocation.scheduler.run(
			job.priority,
			async () => await record(invocation, job, start, { directory, key }),
		))
	);
}

interface Target {
	readonly directory: string;
	readonly key: string;
}

async function record(invocation: Invocation, job: TurnJob<Turn>, start: Start, target: Target) {
	const { config } = invocation.sandbox;
	const project = crypto.randomUUID();
	await using launched = await launch(invocation, {
		arm: job.arm,
		start,
		kind: 'recording',
		prompt: job.turn.prompt,
		overrides: job.turn.overrides,
		project,
		raw: join(config, `${project}.raw.jsonl`),
	});

	return await commitRecording(invocation, job, project, target, launched);
}

async function commitRecording(
	{ sandbox: { config }, digests }: Invocation,
	job: TurnJob<Turn>,
	project: string,
	{ directory, key }: Target,
	{ cwd, worlds, plugin, agent }: Launched,
) {
	const description = describeSession(agent.session);
	const session = agent.session.init?.session_id;
	if (statusOf(description) === 'errored') throw new TurnRecordingError(job, description.errors);
	if (typeof session === 'undefined') {
		throw new TurnRecordingError(job, ['the session never started']);
	}

	return await writeRecording(directory, {
		meta: {
			key,
			harness: digests.harness,
			recorded: Temporal.Now.instant().toString({ smallestUnit: 'second' }),
		},
		session: join(config, 'projects', project, `${session}.jsonl`),
		locations: locationsOf({ cwd, config, session }, plugin),
		workspace: cwd,
		worlds,
	});
}
