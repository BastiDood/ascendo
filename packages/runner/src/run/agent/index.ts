import { readFile } from 'node:fs/promises';

import { redact, redactFile, redactValue } from '@ascendo/adapter/redact';
import type { AgentRun as HarnessRun, HarnessSessions, History } from '@ascendo/core/harness';
import type { Except, Writable } from 'type-fest';

import type { Ledger } from '#run/ledger.ts';
import { bindServer, type OpenServer } from '#run/servers/index.ts';
import { describeSession, ownTotals, type SessionKind, type Totals } from '#run/session.ts';

import { diffHashes } from './changes.ts';
import { hashFiles } from './workspace.ts';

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

	const before = await hashFiles(run.cwd, async path => await readFile(path));

	const carried = resume?.carried;
	// Each report of the session is a running total. It adds only what the session spent since the
	// report before it.
	let counted = carried;
	// The first Fake Server failure ends the session. Its error becomes the error of the run.
	const session: Writable<Except<HarnessRun, 'servers'>> = {
		...run,
		record: kind === 'recording',
		signal: AbortSignal.any([signal, serverFailure.signal]),
		onTotals(totals) {
			ledger.add(kind, ownTotals(totals, counted));
			counted = totals;
		},
	};
	if (typeof resume !== 'undefined') session.continues = resume.recording;

	const reported = await sessions.agent({
		...session,
		servers: fakes.map(({ server }) => server),
	});
	serverFailure.signal.throwIfAborted();

	const { histories, recording, ...details } = reported;
	const redacted: History[] = [];
	for (const history of histories) {
		const text = redact(history.text, credential);
		redacted.push(text === history.text ? history : { ...history, text });
	}

	const outcome: Writable<typeof reported> = {
		...redactValue(details, credential),
		histories: redacted,
	};
	if (typeof recording === 'string') outcome.recording = redact(recording, credential);

	const after = await hashFiles(run.cwd, async path => await redactFile(path, credential));

	return {
		raw: run.raw,
		outcome,
		session: describeSession(outcome.session, outcome.totals, carried),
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

export type AgentResult = Awaited<ReturnType<typeof runAgent>>;

export { prepareHome } from './workspace.ts';
