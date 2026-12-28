import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { PathMap } from '@ascendo/adapter/locations';
import type { NonEmptyTuple } from 'type-fest';
import { z } from 'zod';

import { encodeReach } from '#digest.ts';
import { filesOf } from '#evidence/index.ts';
import { move, readJson, readStored, StagedPath } from '#files/index.ts';
import { lockChain } from '#lock/index.ts';
import { forEachInPool } from '#pool/index.ts';
import { reachOf, type StoredChain } from '#reuse/index.ts';
import { statusOf } from '#session/index.ts';

import { OpenChains } from './chains.ts';
import {
	BLOCKED,
	digestFile,
	digestsIn,
	Directories,
	directoriesOf,
	entriesOf,
	EVIDENCE,
	existing,
	exists,
	makeDirectory,
	REACHED,
	SCORES,
	SESSION,
	sessionsIn,
} from './directories.ts';
import { ResumeData, type ResumeContext } from './resume.ts';
import {
	BlockedRecord,
	SessionDetails,
	StoredSession,
	type StoredMessage,
	type StoredRecord,
	type StoredReply,
} from './session.ts';

export type { FilledSession, LocalReply, StagedSession } from './chains.ts';
export { writeResume } from './resume.ts';
export { WITHHELD, type StoredEvidence } from './session.ts';
export type {
	BlockedRecord,
	OpenChains,
	ResumeData,
	SessionDetails,
	StoredMessage,
	StoredRecord,
	StoredReply,
	StoredSession,
};

const Reached = z.array(z.string());

/** Puts the directories and the names of the reader back into a stored text. */
export interface Restoring {
	readonly session: PathMap;
	/** A judge harness can spell paths in its own way. */
	readonly score: PathMap;
}

const AS_STORED: Restoring = { session: text => text, score: text => text };

/** Where a value that a digest names was read from. */
interface NamedValue<Value> {
	readonly digest: string | null;
	readonly schema: z.ZodType<Value>;
}

/**
 * The sessions of one harness. A session is an entry with a random ID below the key of its chain.
 * Nothing changes an entry except a new score. The entries can thus come from several machines.
 */
export class Store {
	readonly #directories: Directories;
	readonly #restore: Restoring;
	/** Nothing changes a stored session. A later step thus reads only the new ones. */
	readonly #replies = new Map<string, Promise<KnownReply | undefined>>();

	/** Only a reader that shows the paths of a session needs `restore`. */
	constructor(root: string, harness: string, restore: Restoring = AS_STORED) {
		this.#directories = new Directories(root, harness);
		this.#restore = restore;
	}

	/** Every other chain key covers the first one. The lock of the first chain thus guards all of them. */
	async open(keys: Readonly<NonEmptyTuple<string>>, signal: AbortSignal) {
		const [first] = keys;
		const lock = await lockChain(join(this.#directories.locks, first), signal);
		return new OpenChains(this, this.#directories, keys, lock);
	}

	/** Everything that this machine has of each message of a conversation. The caller holds its lock. */
	async readChains(keys: readonly string[]) {
		return await Promise.all(
			keys.map(async (key): Promise<StoredMessage> => {
				const [chain, blocked] = await Promise.all([
					this.#readChain(key, async id => await this.readReply(key, id)),
					this.readBlocked(key),
				]);
				return { chain, blocked };
			}),
		);
	}

	/** The records alone. The exclusive lock of the checkout keeps them stable. */
	async readChain(key: string) {
		return await this.#readChain(key, async id => await this.#readRecord(key, id));
	}

	async #readChain<Session extends StoredRecord>(
		key: string,
		read: (id: string) => Promise<Session | undefined>,
	) {
		const directory = join(this.#directories.cache, key);
		const names = await sessionsIn(directory);
		const [reached, ...entries] = await Promise.all([
			readReached(join(directory, REACHED)),
			...names.map(async id => ({ id, session: await read(id) })),
		]);
		const sessions: Session[] = [];
		const broken: string[] = [];
		for (const { id, session } of entries) {
			if (typeof session === 'undefined') broken.push(id);
			else sessions.push(session);
		}
		return { sessions, reached, broken } satisfies StoredChain<Session>;
	}

	/** The Attempts that a Grader ended before the message of `chain`. */
	async readBlocked(chain: string) {
		const directory = join(this.#directories.cache, chain, BLOCKED);
		const files = await entriesOf(directory);
		const records = await Promise.all(
			files.map(async ({ name }) => await readJson(join(directory, name), BlockedRecord)),
		);
		return records.filter(record => typeof record !== 'undefined');
	}

	/** Another Invocation can have added scores since the last read. */
	async readReply(chain: string, id: string): Promise<StoredReply | undefined> {
		const [known, scores] = await Promise.all([
			this.#replies.getOrInsertComputed(id, async () => await this.#readKnown(chain, id)),
			digestsIn(join(this.#directories.cache, chain, id, SCORES)),
		]);
		if (typeof known !== 'undefined') return { ...known, scores };
	}

	async #readKnown(chain: string, id: string): Promise<KnownReply | undefined> {
		const [record, details] = await Promise.all([
			this.#readSession(chain, id),
			this.#readDetails(chain, id),
		]);
		if (typeof record === 'undefined') return;
		// Evidence without readable details counts as absent.
		if (typeof details === 'undefined') return { ...record, local: false };

		const { directory, ddl, changes, errors, pessimized, disclosed } = details;
		const { session } = record;
		return {
			...record,
			local: true,
			evidence: { directory, ddl, changes },
			// The texts that the record withholds.
			session: { ...session, session: { ...session.session, errors }, pessimized, disclosed },
		};
	}

	async #readRecord(chain: string, id: string): Promise<StoredRecord | undefined> {
		const [record, scores, evidence] = await Promise.all([
			this.#readSession(chain, id),
			digestsIn(join(this.#directories.cache, chain, id, SCORES)),
			this.#findEvidence(chain, id),
		]);
		if (typeof record === 'undefined') return;
		return typeof evidence === 'undefined'
			? { ...record, scores, local: false }
			: { ...record, scores, local: true, evidence: { directory: evidence } };
	}

	async #readSession(chain: string, id: string) {
		const directory = join(this.#directories.cache, chain, id);
		const session = await readStored(
			join(directory, SESSION),
			StoredSession,
			this.#restore.session,
		);
		if (typeof session === 'undefined') return;

		const { startedAt, state, observed } = session;
		const completed = statusOf(session.session.errors) === 'completed';
		return { id, chain, directory, startedAt, completed, state, observed, session };
	}

	async #readDetails(chain: string, id: string) {
		const directory = await this.#findEvidence(chain, id);
		if (typeof directory === 'undefined') return;

		const { details: file } = filesOf(directory);
		const details = await readStored(file, SessionDetails, this.#restore.session);
		if (typeof details !== 'undefined') return { directory, ...details };
	}

	async #findEvidence(chain: string, id: string) {
		const { cache, evidence } = this.#directories;
		for (const directory of [join(cache, chain, id, EVIDENCE), join(evidence, chain, id)]) {
			// oxlint-disable-next-line no-await-in-loop -- few sessions have evidence outside the cache
			if (await exists(directory)) return directory;
		}
	}

	/** What the next message after a Session continues. Absent on another machine and in another `context`. */
	async readResume({ id }: Pick<StoredRecord, 'id'>, context: ResumeContext) {
		return await ResumeData.open(this.resumeOf(id), context);
	}

	resumeOf(id: string) {
		return join(this.#directories.resume, id);
	}

	/**
	 * Absent when no grader with this digest scored the session or when the score is unreadable. Its
	 * texts are withheld when this machine lacks the evidence.
	 */
	async readScore<Value>(
		{ directory, evidence, scores: known }: StoredRecord,
		{ digest, schema }: NamedValue<Value>,
	) {
		if (digest === null || !known.has(digest)) return;

		const { score: restore } = this.#restore;

		if (typeof evidence !== 'undefined') {
			const { scores } = filesOf(evidence.directory);
			const full = await readStored(digestFile(scores, digest), schema, restore);
			if (typeof full !== 'undefined') return full;
		}

		return await readStored(digestFile(join(directory, SCORES), digest), schema, restore);
	}

	/**
	 * Deletes sessions of a chain that stays in use. It also deletes every unreadable session. It
	 * keeps a record of what the sessions reached. An edit of such a file must still rule out the
	 * sessions that ran before it.
	 */
	async prune(
		key: string,
		chain: StoredChain<StoredRecord>,
		keep: (entry: StoredRecord) => boolean,
	) {
		const dropped = chain.sessions.filter(entry => !keep(entry));
		const ids = [...dropped.map(({ id }) => id), ...chain.broken];
		if (ids.length === 0) return;

		const reached = reachOf(chain);
		// An interrupted write loses nothing. The sessions move away only after it.
		if (reached.size > 0) {
			const { digest, content } = encodeReach(reached);
			const directory = join(this.#directories.cache, key, REACHED);
			await makeDirectory(directory);
			await writeFile(digestFile(directory, digest), content);
		}
		await this.delete(ids.map(id => join(this.#directories.cache, key, id)));
	}

	/** Each entry first moves away. No reader thus sees half of one. */
	async delete(paths: Iterable<string>) {
		await makeDirectory(this.#directories.staging);
		await forEachInPool(paths, async path => {
			await using deleting = new StagedPath(
				join(this.#directories.staging, crypto.randomUUID()),
			);
			await move(path, deleting.path);
		});
	}

	/** Everything that quotes a session and all Resume Data. The scores stay. */
	async listTranscripts() {
		const chains = await this.listChains();
		const shared = await Promise.all(
			chains.map(async ({ directory }) => {
				const ids = await sessionsIn(directory);
				const paths = ids.map(id => join(directory, id, EVIDENCE));
				return await existing(paths);
			}),
		);
		const local = await existing([this.#directories.evidence, this.#directories.resume]);
		return [...shared.flat(), ...local];
	}

	/** The parts of a session whose record is gone. */
	async listOrphans() {
		const chains = await this.listChains();
		const lists = await Promise.all(
			chains.map(async ({ directory }) => await sessionsIn(directory)),
		);
		const ids = new Set([REACHED, BLOCKED, ...lists.flat()]);
		const entries = await entriesOf(this.#directories.evidence);
		const evidence = directoriesOf(entries).map(chain =>
			join(this.#directories.evidence, chain),
		);
		const parents = [
			this.#directories.resume,
			...evidence,
			...chains.map(({ directory }) => directory),
		];
		const orphans: string[] = [];
		await Promise.all(
			parents.map(async parent => {
				const children = await entriesOf(parent);
				for (const id of directoriesOf(children)) {
					if (!ids.has(id)) orphans.push(join(parent, id));
				}
			}),
		);
		return orphans;
	}

	/** The key and the directory of each chain. */
	async listChains() {
		const entries = await entriesOf(this.#directories.cache);
		const names = directoriesOf(entries);
		return names.map(key => ({ key, directory: join(this.#directories.cache, key) }));
	}

	/** The number of sessions of a chain with the unreadable ones. */
	async count(chain: string) {
		const { length } = await sessionsIn(join(this.#directories.cache, chain));
		return length;
	}
}

/** A session without the scores, which alone can change. */
type KnownReply = Omit<StoredReply, 'scores'>;

async function readReached(directory: string) {
	const files = await entriesOf(directory);
	const lists = await Promise.all(
		files.map(async ({ name }) => await readJson(join(directory, name), Reached)),
	);
	const reached = new Set<string>();
	for (const list of lists) {
		if (typeof list === 'undefined') continue;
		for (const id of list) reached.add(id);
	}
	return reached;
}
