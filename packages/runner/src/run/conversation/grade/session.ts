import { Memo } from '@ascendo/adapter/memo';

import {
	filesOf,
	readManifest,
	SessionTranscript,
	type SessionManifest,
	type EvidenceFiles,
} from '#evidence/index.ts';
import { SessionWorkspace } from '#run/conversation/grade/workspace.ts';
import type { Invocation } from '#run/invocation.ts';
import { readDatabase, type Snapshots } from '#snapshots/index.ts';
import type { StoredEvidence } from '#store/index.ts';
import type { Start } from '#suite/keys.ts';

export type Loading = Promise<void> | undefined;

interface SessionInputs {
	readonly invocation: Pick<Invocation, 'runtime' | 'restore' | 'finals'>;
	readonly evidence: StoredEvidence;
	readonly start: Start;
}

export class EvidenceError extends Error {
	override readonly name = 'EvidenceError';
}

/** Shared reads and Workspace reconstruction for one Session. */
export class SessionEvidence implements AsyncDisposable {
	readonly #votes;
	readonly #resources = new AsyncDisposableStack();
	readonly invocation;
	readonly stored;
	readonly start;
	#files?: EvidenceFiles;
	#index?: Promise<SessionManifest>;
	#transcript?: SessionTranscript;
	#workspace?: SessionWorkspace;
	#snapshots?: Snapshots;

	constructor({ invocation, evidence, start }: SessionInputs, votes: boolean) {
		this.#votes = votes;
		this.invocation = invocation;
		this.stored = evidence;
		this.start = start;
	}

	async [Symbol.asyncDispose]() {
		await this.#resources.disposeAsync();
	}

	get snapshots() {
		if (typeof this.#snapshots === 'undefined') {
			const get = readDatabase.bind(null, this.#paths.databases);
			this.#snapshots = this.#votes ? new Memo(get) : { get };
		}
		return this.#snapshots;
	}

	get #paths() {
		this.#files ??= filesOf(this.stored.directory);
		return this.#files;
	}

	get steps() {
		this.#transcript ??= new SessionTranscript(
			this.stored.directory,
			this.#paths.transcript,
			this.invocation.restore,
			this.#votes,
		);
		return this.#transcript;
	}

	get manifest() {
		this.#index ??= readManifest(this.#paths.manifest, this.invocation.restore);
		return this.#index;
	}

	async judgeInputs(shared: boolean) {
		return {
			session: await this.manifest,
			workspace: this.workspace,
			blobs: this.#paths.blobs,
			transcript: this.steps.lines(shared),
			ddl: this.stored.ddl,
			world: this.start.world,
			snapshots: this.snapshots,
		};
	}

	get workspace() {
		this.#workspace ??= new SessionWorkspace(this.invocation.finals, this.start, this.stored);
		return this.#workspace;
	}

	/** The copy goes away with the Evidence. */
	async openRoot() {
		await this.workspace.openRoot(this.#resources);
	}
}
