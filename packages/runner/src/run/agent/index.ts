import { redact, redactValue } from '@ascendo/adapter/redact';
import type {
	AgentRun as HarnessRun,
	ContinuedHistory,
	HarnessSessions,
	History,
} from '@ascendo/core/harness';
import type { Except, Writable } from 'type-fest';

import type { Ledger } from '#run/ledger.ts';
import { bindServer, type OpenServer } from '#run/servers/index.ts';
import { describeSession, type SessionKind, type Totals } from '#run/session.ts';

import { diffHashes } from './changes.ts';
import { finalHashes } from './workspace.ts';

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
	readonly before: ReadonlyMap<string, string>;
	readonly resume?: Resume;
}

/** A recorded history to continue and the totals that it carries. */
export interface Resume {
	readonly history: ContinuedHistory;
	readonly carried: Totals;
}

export type AgentResult = Awaited<ReturnType<typeof runAgent>>;

export async function runAgent({
	sandbox: { sessions, ledger },
	kind,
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
		record: kind === 'recording',
		signal: AbortSignal.any([signal, serverFailure.signal]),
		onTotals: ledger.meter(kind, carried),
	};
	if (typeof resume !== 'undefined') session.continues = resume.history;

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
	if (typeof recording !== 'undefined') {
		outcome.recording = { ...recording, text: redact(recording.text, credential) };
	}

	const after = await finalHashes(run.cwd, credential);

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

export { prepareHome } from './workspace.ts';
