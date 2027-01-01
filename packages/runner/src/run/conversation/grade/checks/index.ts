import { once, settleAll, settledValue } from '@ascendo/adapter/settle';
import type { EvidenceSource, GradeContext, Trace } from '@ascendo/core';

import type { Database } from '#database/index.ts';
import { filesOf, readManifest, readTranscript } from '#evidence/index.ts';
import { EvidenceError } from '#run/conversation/grade/errors.ts';
import type { GradedSession } from '#run/conversation/grade/session.ts';
import { createTrace } from '#run/conversation/grade/trace/index.ts';
import { SessionWorkspace } from '#run/conversation/grade/workspace.ts';

import { SessionDatabases } from './databases.ts';

type Loading = Promise<void> | undefined;

/** Code Graders share their trace, Workspace views, and connections until the last check settles. */
export class CheckEvidence implements GradeContext<Database['handle']>, AsyncDisposable {
	readonly runtime;
	readonly workspace;
	readonly #resources = new AsyncDisposableStack();
	readonly #databases;
	readonly #reading: () => Promise<void>;
	#trace?: Trace;

	constructor(session: GradedSession) {
		const {
			runtime,
			restore,
			conversation: {
				messages: [root],
			},
			evidence,
		} = session;
		const { databases, manifest, transcript } = filesOf(evidence.directory);
		this.runtime = runtime;
		this.workspace = new SessionWorkspace(this.#resources, session);
		this.#databases = this.#resources.use(new SessionDatabases(databases, root.case.world));
		this.#reading = once(async () => {
			const [index, steps] = await Promise.allSettled([
				readManifest(manifest, restore),
				readTranscript(evidence.directory, transcript, restore),
			]);
			this.#trace = createTrace({ ...settledValue(index), transcript: settledValue(steps) });
		});
	}

	async [Symbol.asyncDispose]() {
		await this.#resources.disposeAsync();
	}

	get trace() {
		if (typeof this.#trace === 'undefined') throw new TypeError('The trace is not loaded.');
		return this.#trace;
	}

	get db() {
		return this.#databases.handles;
	}

	/** Only pending I/O needs a Promise. All other checks can evaluate immediately. */
	load(sources: readonly EvidenceSource[]): Loading {
		// A database can fail synchronously. Start no reads until every requested handle is open.
		let trace = false;
		let workspace = false;
		for (const source of sources) {
			switch (source.kind) {
				case 'runtime':
				case 'changes':
				case 'initial':
				case 'start':
				case 'end':
					break;
				case 'trace':
					trace = typeof this.#trace === 'undefined';
					break;
				case 'workspace':
					workspace = true;
					break;
				case 'database':
					this.#openDatabases(source.server);
					break;
				case 'databases':
					this.#openDatabases();
			}
		}

		if (trace) {
			const read = this.#reading();
			return waitForEvidence(workspace ? settleAll([read, this.workspace.openRoot()]) : read);
		}
		if (workspace) return waitForEvidence(this.workspace.openRoot());
	}

	#openDatabases(server?: string) {
		try {
			this.#databases.load(server);
		} catch (error) {
			throw new EvidenceError('Could not open a database of the Session.', { cause: error });
		}
	}
}

/** Keep read failures distinct from Grader Errors. No read may outlive its resources. */
async function waitForEvidence(task: Promise<unknown>) {
	try {
		await task;
	} catch (error) {
		throw new EvidenceError('Could not load Session Evidence.', { cause: error });
	}
}
