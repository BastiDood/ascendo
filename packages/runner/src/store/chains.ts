import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';

import { digestValue } from '#digest.ts';
import { filesOf } from '#evidence/index.ts';
import { move, removeTree, StagedPath, writeJson } from '#files/index.ts';
import type { StoredChain } from '#reuse/index.ts';

import {
	BLOCKED,
	digestFile,
	EVIDENCE,
	makeDirectory,
	SCORES,
	SESSION,
	type Directories,
} from './directories.ts';
import { loseResume } from './resume.ts';
import type {
	BlockedRecord,
	StoredMessage,
	StoredEvidence,
	StoredRecord,
	StoredReply,
	StoredSession,
} from './session.ts';

/** Where a new session writes its parts before they move into place. */
export interface StagedSession {
	readonly id: string;
	readonly evidence: string;
	readonly resume: string;
	/** The directory of the raw logs, which outlive a session that crashes. */
	readonly logs: string;
}

export interface FilledSession {
	readonly session: StoredSession;
	/** The evidence holds a file that Git interprets. */
	readonly hasGitFile: boolean;
	/** The next message of the Attempt can follow. */
	readonly resumable: boolean;
}

export interface WrittenScore {
	readonly digest: string;
	/** The score without what a grader wrote. */
	readonly shared: string;
	readonly full: string;
}

/** A reply whose Evidence is on this machine. Only its fresh grades write scores. */
export interface LocalReply extends StoredReply {
	readonly evidence: StoredEvidence;
}

/** What the lock of a conversation does not guard on its own. */
interface ChainStore {
	readonly readChains: (keys: readonly string[]) => Promise<readonly StoredMessage[]>;
	readonly readChain: (key: string) => Promise<StoredChain<StoredRecord>>;
	readonly readReply: (chain: string, id: string) => Promise<StoredReply | undefined>;
	readonly prune: (
		key: string,
		chain: StoredChain<StoredRecord>,
		keep: (entry: StoredRecord) => boolean,
	) => Promise<void>;
	readonly resumeOf: (id: string) => string;
}

/** A lock that knows whether it is still held. */
interface HeldLock extends Disposable {
	readonly disposed: boolean;
}

/**
 * The chains of one conversation while this Invocation holds their lock. Only it can write to them.
 * Another Invocation waits and then reuses what this one stored.
 */
export class OpenChains implements Disposable {
	readonly #store: ChainStore;
	readonly #directories: Directories;
	readonly #keys: readonly string[];
	readonly #lock: HeldLock;

	constructor(
		store: ChainStore,
		directories: Directories,
		keys: readonly string[],
		lock: HeldLock,
	) {
		this.#store = store;
		this.#directories = directories;
		this.#keys = keys;
		this.#lock = lock;
	}

	[Symbol.dispose]() {
		this.#lock[Symbol.dispose]();
	}

	/** Deletes every Attempt. What their Sessions reached keeps counting. */
	async clear() {
		this.#assertHeld();
		await settleAll(
			this.#keys.map(async key => {
				await this.#store.prune(key, await this.#store.readChain(key), () => false);
			}),
		);
	}

	async read() {
		return await this.#store.readChains(this.#keys);
	}

	/**
	 * Stores the Session that answers the message at `index`. The entry moves into place last. A
	 * reader thus never sees an entry whose other parts are missing.
	 */
	async add(index: number, fill: (staged: StagedSession) => Promise<FilledSession>) {
		this.#assertHeld();
		const chain = this.#keyAt(index);
		const id = crypto.randomUUID();
		const { cache, evidence, staging, logs } = this.#directories;
		await using staged = new StagedPath(join(staging, id));
		const entry = join(staged.path, '+entry');
		const parts = {
			id,
			evidence: join(staged.path, EVIDENCE),
			resume: join(staged.path, '+resume'),
			logs: join(logs, chain, id),
		};
		await settleAll([entry, parts.evidence].map(async path => await makeDirectory(path)));

		const { session, hasGitFile, resumable } = await fill(parts);
		this.#assertHeld();
		await writeJson(join(entry, SESSION), session);

		await using rollback = new AsyncDisposableStack();
		// Git would commit only a part of an Evidence with such a file.
		const kept = hasGitFile ? join(evidence, chain, id) : join(entry, EVIDENCE);
		await place(parts.evidence, kept, rollback);
		if (resumable) await place(parts.resume, this.#store.resumeOf(id), rollback);
		await place(entry, join(cache, chain, id));

		// Publication transfers ownership of the private parts to the stored Session.
		rollback.move();

		// The invocation reads the session as every later one does.
		const reply = await this.#store.readReply(chain, id);
		if (typeof reply?.evidence === 'undefined') {
			throw new TypeError(`Invalid stored session \`${id}\`.`);
		}
		return reply;
	}

	/** The provider never accepts the history after the Session again. */
	async lose({ id }: Pick<StoredReply, 'id'>) {
		this.#assertHeld();
		await loseResume(this.#store.resumeOf(id));
	}

	async writeScore(
		{ chain, directory, evidence }: Pick<LocalReply, 'chain' | 'directory' | 'evidence'>,
		{ digest, shared, full }: WrittenScore,
	) {
		this.#assertHeld();
		this.#check(chain);
		// A reader takes the shared score as the proof that the other one is complete.
		const { scores } = filesOf(evidence.directory);
		await this.#replace(digestFile(scores, digest), full);
		await this.#replace(digestFile(join(directory, SCORES), digest), shared);
	}

	/**
	 * Records that a Blocked Attempt counts for the message at `index`, which it missed. Two machines
	 * write the same file for it.
	 */
	async block(index: number, { session, state, scores }: BlockedRecord) {
		this.#assertHeld();
		const content = { session, state, scores };
		const directory = join(this.#directories.cache, this.#keyAt(index), BLOCKED);
		await this.#replace(
			digestFile(directory, digestValue(content)),
			`${JSON.stringify(content)}\n`,
		);
	}

	/** The directory of the raw logs of a Session. */
	logsOf({ chain, id }: Pick<StoredReply, 'chain' | 'id'>) {
		this.#check(chain);
		return join(this.#directories.logs, chain, id);
	}

	/** Only an unreadable file is at the path. */
	async #replace(file: string, text: string) {
		const { staging } = this.#directories;
		await using staged = new StagedPath(join(staging, crypto.randomUUID()));
		await Promise.all([makeDirectory(dirname(file)), makeDirectory(staging)]);
		await writeFile(staged.path, text);
		await removeTree(file);
		await move(staged.path, file);
	}

	/** Another Invocation can write as soon as the lock is free. */
	#assertHeld() {
		if (this.#lock.disposed) throw new TypeError('The lock of the conversation is released.');
	}

	#keyAt(index: number) {
		const key = this.#keys[index];
		if (typeof key === 'undefined') throw new TypeError(`No message \`${index}\`.`);
		return key;
	}

	#check(chain: string) {
		if (!this.#keys.includes(chain)) {
			throw new TypeError(`Another conversation has the chain \`${chain}\`.`);
		}
	}
}

async function place(from: string, to: string, rollback?: AsyncDisposableStack) {
	await makeDirectory(dirname(to));
	await move(from, to);
	rollback?.defer(move.bind(null, to, from));
}
