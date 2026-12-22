import { join } from 'node:path';

import { turnChainKey, sessionKey, startAfter, worldStart, type Start } from '#run/chain.ts';
import { digestSnapshot, digestValue } from '#run/digest/index.ts';
import { turnKey, type Turn } from '#run/discover/index.ts';
import { GRADING_FILES } from '#run/evidence-files.ts';
import { chooseGeneration, type Generation } from '#run/generation.ts';
import { gradeSession } from '#run/grading.ts';
import { copyRecording, openRecording, restoreCauses, type Recording } from '#run/history/index.ts';
import { nameOf, sessionPathsOf } from '#run/homes.ts';
import type { Invocation } from '#run/invocation.ts';
import { lockChain } from '#run/lock/index.ts';
import { votePriority, type TurnJob } from '#run/plan/index.ts';
import { workspaceOf } from '#run/snapshot.ts';

import { evaluateAssertions } from './assertions.ts';
import { record } from './capture.ts';

/**
 * The recording in the generation of the chain of the turn, which the turn records when the
 * generation holds none. `Invocation.recordings` memoizes it. A turn thus chooses its generation
 * once. A recording is a fixed start, which no tally counts. It thus needs no minimum of attempts.
 * The turn holds the lock of its chain from the read of its generations until it copied its
 * recording into the directory of the invocation.
 */
export async function recordTurn(
	invocation: Invocation,
	job: TurnJob<Turn>,
): Promise<RecordingResult> {
	const { turn } = job;
	const { store, refreshConditions, digests } = invocation;
	const force = refreshConditions.has(job.condition);
	let start: Start;
	if (typeof job.parent === 'undefined') {
		start = worldStart(invocation.starts, turn.conversation, turn.world);
	} else {
		const parent = await invocation.recordings.get(job.parent);
		if (parent.status === 'invalid') return parent;
		start = startAfter(job.parent, parent.recording);
	}

	const chain = turnChainKey(invocation, job, start);

	// The parent turn released its lock once it copied its recording.
	// The turn thus holds one lock at a time.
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

	const kept =
		existing ??
		(await invocation.scheduler.run(job.priority, invocation.signal, async () => {
			const paths = sessionPathsOf(join(invocation.agents, nameOf(key)), '+workspace');
			return await record(invocation, job, { start, directory, paths });
		}));

	const recording = restoreCauses(kept, invocation.restore);
	const assertion =
		turn.graders.length + turn.judges.length === 0
			? null
			: await validateRecording(
					invocation,
					job,
					recording,
					generation,
					typeof existing === 'undefined',
				);
	return assertion === null || assertion.valid
		? {
				status: 'valid',
				assertion,
				recording: await copyRecording(
					recording,
					join(invocation.recordingCopies, crypto.randomUUID()),
				),
			}
		: { status: 'invalid', assertion, origin: job };
}

export type RecordingAssertion = Awaited<ReturnType<typeof validateRecording>>;

/** Check the exact Recording under its Chain lock before any descendant can resume it. */
async function validateRecording(
	invocation: Invocation,
	job: TurnJob<Turn>,
	{ directory, ddl, changes, digest: resume }: Recording,
	generation: Generation,
	fresh: boolean,
) {
	const { turn, condition, judgeSteps } = job;
	let key = sessionKey(generation);
	if (turn.judges.length > 0 || turn.graders.some(({ grader }) => grader.cache)) {
		const { digest } = await digestSnapshot(directory, GRADING_FILES, workspaceOf(directory));
		key = digestValue({ session: key, recording: resume, digest, changes });
	}

	const { graders, errors } = await gradeSession(
		{
			invocation,
			job: {
				subject: turn,
				voteOrder: invocation.voteOrder,
				recording: job,
				gradePriority: votePriority(job, { steps: judgeSteps }),
			},
			directory,
			key,
			run: { case: turnKey(turn), condition, attempt: 1 },
			fresh,
			world: turn.world,
			ddl,
		},
		changes,
	);
	return {
		turn: turnKey(turn),
		condition,
		generation: generation.number,
		...evaluateAssertions(graders, errors),
	};
}

interface ValidRecording {
	readonly status: 'valid';
	readonly recording: Recording;
	readonly assertion: RecordingAssertion | null;
}
interface InvalidRecording {
	readonly status: 'invalid';
	readonly origin: TurnJob<Turn>;
	readonly assertion: RecordingAssertion;
}
export type RecordingResult = ValidRecording | InvalidRecording;
export type RecordingStatus =
	| Pick<ValidRecording, 'status'>
	| Pick<InvalidRecording, 'status' | 'assertion'>;
