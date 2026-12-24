import { Memo } from '@ascendo/adapter/memo';
import { settledValue } from '@ascendo/adapter/settle';

import type { Start } from '#run/chain.ts';
import {
	filesOf,
	readManifest,
	SessionTranscript,
	type SessionManifest,
	type EvidenceFiles,
} from '#run/evidence/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { readDatabase, type Snapshots } from '#run/snapshot.ts';
import type { StoredEntry } from '#run/store.ts';
import type { WorkspaceRoots } from '#run/workspace.ts';

export type Loading = Promise<void> | undefined;

interface SessionInputs {
	readonly invocation: Pick<Invocation, 'runtime' | 'servers' | 'restore' | 'finals'>;
	readonly entry: StoredEntry;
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
	readonly #entry;
	readonly start;
	readonly roots: WorkspaceRoots = {};
	#files?: EvidenceFiles;
	#index?: Promise<SessionManifest>;
	#transcript?: SessionTranscript;
	#starting?: Promise<void>;
	#ending?: Promise<void>;
	#snapshots?: Snapshots;

	constructor({ invocation, entry, start }: SessionInputs, votes: boolean) {
		this.#votes = votes;
		this.invocation = invocation;
		this.#entry = entry;
		this.start = start;
	}

	async [Symbol.asyncDispose]() {
		await this.#resources.disposeAsync();
	}

	get stored() {
		if (typeof this.#entry.evidence === 'undefined') {
			throw new TypeError(`Session \`${this.#entry.id}\` has no Evidence on this machine.`);
		}
		return this.#entry.evidence;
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
		const [index, final] = await Promise.allSettled([this.manifest, this.end]);
		settledValue(final);
		const { root } = this.roots;
		if (typeof root === 'undefined') throw new TypeError('The final Workspace is not loaded.');

		return {
			session: settledValue(index),
			workspace: root,
			blobs: this.#paths.blobs,
			transcript: this.steps.lines(shared),
			ddl: this.stored.ddl,
			world: this.start.world,
			snapshots: this.snapshots,
		};
	}

	get end() {
		this.#ending ??= this.#readEnd();
		return this.#ending;
	}

	async #readEnd() {
		await this.origin;
		this.roots.root = await this.invocation.finals.open(
			this.#resources,
			this.roots.origin,
			this.#entry,
		);
	}

	get origin() {
		this.#starting ??= this.#readStart();
		return this.#starting;
	}

	async #readStart() {
		this.roots.origin = await this.invocation.finals.startOf(this.start);
	}
}
