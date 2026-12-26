import { settledValue } from '@ascendo/adapter/settle';
import type { EvidenceSource, GradeContext, Trace } from '@ascendo/core';

import type { Database } from '#run/database.ts';
import { EvidenceError, type Loading, type SessionEvidence } from '#run/grade/session.ts';
import { createTrace } from '#run/grade/trace/index.ts';

import { SessionDatabases } from './databases.ts';

/** Code Graders share their trace, Workspace views, and connections until the last check settles. */
export class CheckEvidence implements GradeContext<Database['handle']>, Disposable {
	readonly #session;
	#reading?: Promise<void>;
	#trace?: Trace;
	#connections?: SessionDatabases;

	constructor(session: SessionEvidence) {
		this.#session = session;
	}

	[Symbol.dispose]() {
		this.#connections?.[Symbol.dispose]();
	}

	get runtime() {
		return this.#session.invocation.runtime;
	}

	get trace() {
		if (typeof this.#trace === 'undefined') throw new TypeError('The trace is not loaded.');
		return this.#trace;
	}

	get workspace() {
		return this.#session.workspace;
	}

	get db() {
		return this.#databases.handles;
	}

	get #databases() {
		this.#connections ??= new SessionDatabases(
			this.#session.invocation.servers,
			this.#session.snapshots,
			this.#session.start.world,
		);
		return this.#connections;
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
				if (typeof this.#trace === 'undefined') {
					this.#reading ??= this.#readTrace();
					return this.#reading;
				}
				return;
			case 'workspace':
				return this.#session.openRoot();
			case 'database':
				return this.#databases.load(source.server);
			case 'databases':
				return this.#databases.load();
		}
	}

	async #readTrace() {
		const [index, transcript] = await Promise.allSettled([
			this.#session.manifest,
			this.#session.steps.read(),
		]);
		this.#trace = createTrace({ ...settledValue(index), transcript: settledValue(transcript) });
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
