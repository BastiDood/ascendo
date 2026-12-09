import { readFile } from 'node:fs/promises';

import type { Except, Writable } from 'type-fest';

import type { AgentRun as HarnessRun, HarnessSessions } from '#adapter/harness.ts';
import type { Database } from '#run/database.ts';
import type { Server, ServerStart } from '#run/discover/index.ts';
import type { Ledger } from '#run/ledger.ts';
import { redactFile, redactValue } from '#run/redact.ts';
import { createToolServer, type ToolListing } from '#run/servers/server.ts';
import { describeSession, ownTotals, type SessionKind, type Totals } from '#run/session.ts';

import { diffHashes } from './changes.ts';
import { hashFiles } from './workspace.ts';

/** A fake server of one session: its tools with their faults and its database. */
export interface OpenServer {
	readonly id: string;
	readonly tools: ServerStart<Server>['tools'];
	readonly listing: ToolListing;
	readonly database: Database;
}

/** What every session of the invocation shares. */
export interface Sandbox {
	/** The harness of the suite, started once for the invocation. */
	readonly sessions: HarnessSessions;
	/** The sessions of the judge harness, which are `sessions` when the harness judges its own runs. */
	readonly judges: HarnessSessions;
	readonly ledger: Ledger;
}

export interface AgentRun extends Except<
	HarnessRun,
	'servers' | 'continues' | 'record' | 'onTotals'
> {
	readonly sandbox: Sandbox;
	readonly kind: Exclude<SessionKind, 'judge'>;
	readonly worlds: readonly OpenServer[];
	readonly resume?: Resume;
}

/** A recorded session to continue and the totals that its transcript carries. */
export interface Resume {
	readonly recording: string;
	readonly carried: Totals;
}

export async function runAgent({
	sandbox: { sessions, ledger },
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

	const before = await hashFiles(run.cwd, async path => await readFile(path));

	const carried = resume?.carried;
	// Each report of the session is a running total. It adds only what the session spent since the
	// report before it.
	let counted = carried;
	// The first tool failure ends the session. Its error becomes the error of the run.
	const session: Writable<Except<HarnessRun, 'servers'>> = {
		...run,
		record: kind === 'recording',
		signal: AbortSignal.any([signal, toolFailure.signal]),
		onTotals(totals) {
			ledger.add(kind, ownTotals(totals, counted));
			counted = totals;
		},
	};
	if (typeof resume !== 'undefined') session.continues = resume.recording;

	const { credential } = sessions;
	const reported = await sessions.agent({
		...session,
		servers: fakes.map(({ server }) => ({
			id: server.id,
			tools: server.tools,
			// A tool can store its arguments in the database.
			call: async (tool, args) => await server.call(tool, redactValue(args, credential)),
		})),
	});
	toolFailure.signal.throwIfAborted();

	const outcome = redactValue(reported, credential);
	const after = await hashFiles(run.cwd, async path => await redactFile(path, credential));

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
export { prepareHome } from './workspace.ts';
