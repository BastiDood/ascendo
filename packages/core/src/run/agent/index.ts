import type { Writable } from 'type-fest';

import type { AgentRun as HarnessRun } from '#adapter/harness.ts';
import type { ToolServer } from '#adapter/tools.ts';
import type { Database } from '#run/database.ts';
import type { Server, ServerStart } from '#run/discover/index.ts';
import { runOnHarness, type StartedHarness } from '#run/harness.ts';
import type { Ledger } from '#run/ledger.ts';
import { createToolServer, type ToolListing } from '#run/servers/server.ts';
import { describeSession, ownTotals, type SessionKind, type Totals } from '#run/session.ts';

import { diffHashes } from './changes.ts';
import { hashFiles } from './workspace.ts';

/** A fake server of one session: its tools with their faults, and its database. */
export interface OpenServer {
	readonly id: string;
	readonly tools: ServerStart<Server>['tools'];
	readonly listing: ToolListing;
	readonly database: Database;
}

/** What every session of the invocation shares. */
export interface Sandbox {
	readonly harness: StartedHarness;
	/** The configuration directory of the harness, which the stored files name. */
	readonly config: string;
	/** The home of every session, which the stored files name. */
	readonly home: string;
	readonly ledger: Ledger;
}

export interface AgentRun extends Omit<
	HarnessRun<ToolServer>,
	'servers' | 'resume' | 'record' | 'onTotals'
> {
	readonly sandbox: Sandbox;
	readonly kind: Exclude<SessionKind, 'judge'>;
	readonly worlds: readonly OpenServer[];
	/** Forked, so that the recorded session stays the same. */
	readonly resume?: Resume;
}

/** A recorded session to continue, with the totals that its transcript carries. */
export interface Resume {
	readonly session: string;
	readonly carried: Totals;
}

export async function runAgent({
	sandbox: { harness, ledger },
	kind,
	worlds,
	resume,
	signal,
	...run
}: AgentRun) {
	const toolFailure = new AbortController();
	const fakes = worlds.map(({ id, tools, listing, database }) =>
		createToolServer({
			id,
			tools,
			listing,
			db: database.handle,
			onFailure(error) {
				toolFailure.abort(error);
			},
		}),
	);

	const before = await hashFiles(run.cwd);
	const carried = resume?.carried;
	// The first tool failure ends the session, and its error becomes the error of the run.
	const session: Writable<Omit<HarnessRun<ToolServer>, 'servers'>> = {
		...run,
		record: kind === 'recording',
		signal: AbortSignal.any([signal, toolFailure.signal]),
		onTotals(totals) {
			const { costUsd } = ownTotals(totals, carried);
			ledger.add(kind, costUsd);
		},
	};
	if (typeof resume !== 'undefined') session.resume = resume.session;

	const outcome = await runOnHarness(
		harness,
		session,
		fakes.map(({ server }) => server),
	);
	toolFailure.signal.throwIfAborted();
	const after = await hashFiles(run.cwd);

	return {
		outcome,
		session: describeSession(outcome.session, outcome.totals, carried),
		changes: diffHashes(before, after),
		calls: Object.fromEntries(
			fakes.map(({ server: { id }, calls }) => [id, Object.fromEntries(calls)]),
		),
	};
}

export type AgentResult = Awaited<ReturnType<typeof runAgent>>;

export { listTools, type ToolListing } from '#run/servers/server.ts';
export { prepareWorkspace } from './workspace.ts';
