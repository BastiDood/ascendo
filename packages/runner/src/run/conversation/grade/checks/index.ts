import { once, settledValue } from '@ascendo/adapter/settle';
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

	constructor({
		runtime,
		restore,
		workspaces,
		conversation: {
			start,
			messages: [root],
		},
		earlier,
		evidence,
	}: GradedSession) {
		const { databases, manifest, transcript } = filesOf(evidence.directory);
		this.runtime = runtime;
		this.workspace = new SessionWorkspace(workspaces, { start, earlier }, evidence);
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
		let first: Loading;
		let pending: Promise<void>[] | undefined;
		for (const source of sources) {
			const task = this.#request(source);
			if (typeof task === 'undefined') continue;
			if (typeof first === 'undefined') {
				first = task;
				continue;
			}

			pending ??= [first];
			pending.push(task);
		}

		if (typeof pending === 'undefined') {
			if (typeof first === 'undefined') return;
			return waitForEvidence(first);
		}

		return waitForEvidence(Promise.allSettled(pending));
	}

	#request(source: EvidenceSource): Loading {
		switch (source.kind) {
			case 'runtime':
			case 'changes':
			case 'initial':
			case 'start':
			case 'end':
				// A view reads its files itself.
				return;
			case 'trace':
				if (typeof this.#trace === 'undefined') return this.#reading();
				return;
			case 'workspace':
				return this.workspace.openRoot(this.#resources);
			case 'database':
				this.#openDatabases(source.server);
				return;
			case 'databases':
				this.#openDatabases();
		}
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
async function waitForEvidence(task: Promise<void> | Promise<PromiseSettledResult<void>[]>) {
	try {
		const results = await task;
		if (typeof results === 'undefined') return;
		for (const result of results) settledValue(result);
	} catch (error) {
		throw new EvidenceError('Could not load Session Evidence.', { cause: error });
	}
}
