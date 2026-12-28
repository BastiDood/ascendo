import { redactValue } from '@ascendo/adapter/redact';
import type { AgentOutcome, AgentRun as HarnessRun, ContinuedHistory } from '@ascendo/core/harness';
import type { Except, Writable } from 'type-fest';
import { z } from 'zod';

import type { StartedHarness } from '#run/usage.ts';
import { bindServer, type OpenServer } from '#servers/index.ts';
import {
	describeSession,
	ReportedDescription,
	StoredExcerptId,
	Totals,
	type Corrections,
} from '#session/index.ts';
import { hashWorkspace } from '#snapshots/index.ts';

import { diffHashes } from './changes.ts';

/** What the harness reports of an agent session besides the files that it left. */
const ReportedAgent = z.strictObject({
	main: z.string().exactOptional(),
	invoked: z.array(
		z.strictObject({
			kind: z.enum(['skill', 'agent']),
			threadId: z.string().exactOptional(),
			plugin: z.string().exactOptional(),
			name: z.string(),
			excerpt: StoredExcerptId.exactOptional(),
		}),
	),
	session: ReportedDescription,
	totals: Totals.exactOptional(),
	delegated: Totals.exactOptional(),
	lostReasoning: z.boolean().exactOptional(),
	unmapped: z.literal(true).exactOptional(),
	unrecorded: z.literal(true).exactOptional(),
}) satisfies z.ZodType<Except<AgentOutcome, 'histories'>>;

export interface AgentRun extends Except<HarnessRun, 'servers' | 'continues' | 'onTotals'> {
	readonly agent: StartedHarness;
	readonly worlds: readonly OpenServer[];
	readonly before: ReadonlyMap<string, string>;
	readonly resume?: Resume;
}

/** The history of the message before and the totals that it carries. */
export interface Resume {
	readonly history: ContinuedHistory;
	readonly carried: Totals;
}

export type AgentResult = Awaited<ReturnType<typeof runAgent>>;

export async function runAgent({
	agent: { sessions, meter },
	worlds,
	before,
	resume,
	signal,
	...run
}: AgentRun) {
	const serverFailure = new AbortController();
	const { credential } = sessions;

	let sequence = 0;
	const fakes = worlds.map(world => bindServer(world, credential, onFailure, nextSequence));

	function onFailure(error: Error) {
		serverFailure.abort(error);
	}

	function nextSequence() {
		return ++sequence;
	}

	const carried = resume?.carried;
	// The first Fake Server failure ends the session. Its error becomes the error of the run.
	const session: Writable<Except<HarnessRun, 'servers'>> = {
		...run,
		signal: AbortSignal.any([signal, serverFailure.signal]),
		onTotals: meter.start(carried),
	};
	if (typeof resume !== 'undefined') session.continues = resume.history;

	const reported = await sessions.agent({
		...session,
		servers: fakes.map(({ server }) => server),
	});
	serverFailure.signal.throwIfAborted();

	const { histories, ...details } = reported;
	const outcome = {
		...redactValue(details, ReportedAgent, credential),
		histories,
	} satisfies typeof reported;

	const spent: Writable<Corrections> = {};
	if (typeof carried !== 'undefined') spent.carried = carried;
	if (typeof outcome.delegated !== 'undefined') {
		spent.delegated = outcome.delegated;
		meter.add(outcome.delegated);
	}

	const { session: description } = outcome;
	const errors = [...description.errors];
	// A reply without the earlier reasoning says nothing about the plugin.
	if (outcome.lostReasoning === true) {
		errors.push('The provider dropped the reasoning of the earlier messages.');
	}

	const after = await hashWorkspace(run.cwd);

	return {
		raw: run.raw,
		outcome,
		session: describeSession({ ...description, errors }, outcome.totals, spent),
		changes: diffHashes(before, after),
		handlers: fakes
			.values()
			.flatMap(({ executed }) => executed)
			.toArray(),
		calls: Object.fromEntries(
			fakes.map(({ server: { id }, calls }) => [id, Object.fromEntries(calls)]),
		),
	};
}
