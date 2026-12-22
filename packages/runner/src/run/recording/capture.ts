import { settleAll } from '@ascendo/adapter/settle';
import { AscendoError } from '@ascendo/core';

import type { Start } from '#run/chain.ts';
import type { Condition } from '#run/condition.ts';
import { turnKey, type Turn } from '#run/discover/index.ts';
import { writeEvidence } from '#run/evidence.ts';
import { digestObserved } from '#run/generation.ts';
import {
	replaceRecording,
	locationsOf,
	replaceLocations,
	scrubbedCauses,
	writeRecording,
	type RecordedTurn,
	type PathMap,
} from '#run/history/index.ts';
import type { SessionPaths } from '#run/homes.ts';
import type { Invocation } from '#run/invocation.ts';
import { launch, type Launched } from '#run/launch.ts';
import { observeSession } from '#run/observe/index.ts';
import type { TurnJob } from '#run/plan/index.ts';
import { statusOf } from '#run/session.ts';
import { writeMessages } from '#run/store.ts';

/** Later turns and cases resume a recording. A recording must thus end without an error. */
class TurnRecordingError extends AscendoError {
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

/** Where a turn records: its start, its store entry, and its home. */
interface RecordingTarget {
	readonly start: Start;
	readonly directory: string;
	readonly paths: SessionPaths;
}

export async function record(
	invocation: Invocation,
	job: TurnJob<Turn>,
	{ start, directory, paths }: RecordingTarget,
) {
	const { store, machine } = invocation;
	const { spell, normalize } = invocation.sandbox.sessions;
	const raw = store.rawLogOf(directory);
	return await replaceRecording(store.staging, directory, async staging => {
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
			spell,
		);
		const turn = recordedTurn(job, launched, invocation.digests, scrub);
		await settleAll([
			writeRecording(staging, turn),
			writeMessages(staging, agent.outcome.messages, scrub),
			writeEvidence(
				staging,
				{ ...agent, logs: store.logsOf(directory) },
				{ normalize, scrub },
			),
		]);
		return turn.meta;

		function scrub(text: string) {
			return replaceLocations(text, locations, { ...machine, spell });
		}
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
	scrub: PathMap,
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
			...scrubbedCauses(seen, scrub),
		},
		recording,
		workspace: cwd,
		worlds,
	} satisfies RecordedTurn;
}
