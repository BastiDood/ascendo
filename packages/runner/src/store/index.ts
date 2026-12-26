import type { Dirent } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { PathMap } from '@ascendo/adapter/locations';
import { settleAll } from '@ascendo/adapter/settle';
import type { WorkspaceChange } from '@ascendo/core';
import { z } from 'zod';

import {
	cacheDirectory,
	evidenceDirectory,
	locksDirectory,
	logsDirectory,
	resumeDirectory,
	stagingDirectory,
} from '#artifacts.ts';
import { digestValue, encodeReach } from '#digest.ts';
import { filesOf } from '#evidence/index.ts';
import {
	ifExists,
	move,
	readJson,
	readStored,
	removeTree,
	StagedPath,
	writeJson,
} from '#files/index.ts';
import { forEachInPool } from '#pool/index.ts';
import {
	ObservedDigests,
	StoredDisclosure,
	StoredPessimization,
	reachOf,
	type ReusableSession,
	type StoredChain,
} from '#reuse/index.ts';
import { StoredExcerptId } from '#run/reported.ts';
import { SessionDescription, statusOf } from '#session/index.ts';

const Change = z.strictObject({
	path: z.string(),
	status: z.enum(['created', 'modified', 'deleted']),
}) satisfies z.ZodType<WorkspaceChange>;

const SESSION = '+session.json';
const SCORES = '+scores';
const EVIDENCE = '+evidence';
/** It is beside the IDs of the sessions. */
const REACHED = '+reached';
/** Beside the sessions of the last message of a conversation. */
const BLOCKED = '+blocked';
const JSON_FILE = '.json';

/** Stands for a text that quotes a session or a grader in what every teammate gets. */
export const WITHHELD = 'This machine does not have this text.';

export type StoredSession = Readonly<z.infer<typeof StoredSession>>;
/**
 * What the reuse rule and the verdicts read of a session. It never changes. A team shares it by
 * default. `WITHHELD` replaces every quoted text.
 */
export const StoredSession = z.strictObject({
	/** An ISO instant. */
	startedAt: z.string(),
	/** The ID of the Session that answered the message before. */
	continues: z.string().exactOptional(),
	/** The harness version that ran the session. A later message of an Attempt never runs on another one. */
	version: z.string(),
	session: SessionDescription,
	/** The excerpts that fired, which the report names after the triggers of the case. */
	triggers: z.array(StoredExcerptId),
	/** The digest of each dependency that the session could have reached. */
	state: z.record(z.string(), z.string()),
	/** The dependencies that the session reached. */
	observed: ObservedDigests,
	/** Each plugin that the session observed whole. Each entry gives the reason. A call or a line of an output that caused it is its cause. */
	pessimized: z.array(StoredPessimization).readonly(),
	/** Each mention of scripts that `dangerouslyDeclaredReads` declares in the session. */
	disclosed: z.array(StoredDisclosure).readonly(),
});

export type SessionDetails = Readonly<z.infer<typeof SessionDetails>>;
/** The rest of the record. It is a part of the evidence, which can stay on this machine. */
export const SessionDetails = z.strictObject({
	/** The generated definitions of each Fake Server database. */
	ddl: z.record(z.string(), z.string().trim()),
	changes: z.array(Change),
	errors: z.array(z.string()),
	pessimized: StoredSession.shape.pessimized,
	disclosed: StoredSession.shape.disclosed,
});

export interface StoredEvidence extends Pick<SessionDetails, 'ddl' | 'changes'> {
	readonly directory: string;
}

const Reached = z.array(z.string());

export type BlockedRecord = Readonly<z.infer<typeof BlockedRecord>>;
/**
 * A Blocked Attempt has no reply to the messages after its last one. This record beside the replies to
 * the last message of the conversation tells for which inputs of the missed messages it counts.
 */
const BlockedRecord = z.strictObject({
	/** The ID of the Session that a Grader blocked. */
	session: z.string(),
	/** The digest of everything that a missed message can reach. */
	state: StoredSession.shape.state,
	/** The digest of each Grader that would have run on the missed messages. */
	scores: z.array(z.string()).readonly(),
});

/** A session of the store with where its parts are. */
export interface StoredEntry extends ReusableSession {
	/** The key of its chain. */
	readonly chain: string;
	readonly directory: string;
	/** Absent on a machine that has only the results of the session. */
	readonly evidence?: StoredEvidence;
	/** The digest of each grader and each judge that scored the session. */
	readonly scores: ReadonlySet<string>;
	readonly session: StoredSession;
}

/** Where a new session writes its parts before they move into place. */
export interface StagedSession {
	readonly evidence: string;
	readonly resume: string;
}

interface WrittenScore {
	readonly digest: string;
	/** The score without what a grader wrote. */
	readonly shared: string;
	readonly full: string;
}

interface FilledSession {
	readonly session: StoredSession;
	/** The evidence holds a file that Git interprets. */
	readonly hasGitFile: boolean;
	/** The next message of the Attempt can follow. */
	readonly resumable: boolean;
}

/**
 * The sessions of one harness. A session is an entry with a random ID below the key of its chain.
 * Nothing changes an entry except a new score. The entries can thus come from several machines.
 */
export class Store {
	readonly #cache: string;
	readonly #evidence: string;
	readonly #resume: string;
	readonly #locks: string;
	readonly #logs: string;
	readonly #staging: string;
	readonly #restore: PathMap;

	/** Only a reader that shows the paths of a session needs `restore`. */
	constructor(root: string, harness: string, restore: PathMap = text => text) {
		this.#cache = join(cacheDirectory(root), harness);
		this.#evidence = join(evidenceDirectory(root), harness);
		this.#resume = join(resumeDirectory(root), harness);
		this.#locks = join(locksDirectory(root), harness);
		this.#logs = join(logsDirectory(root), harness);
		this.#staging = join(stagingDirectory(root), harness);
		this.#restore = restore;
	}

	lockOf(chain: string) {
		return join(this.#locks, chain);
	}

	/** The raw logs of a session, which outlive a session that crashes. */
	logsOf(chain: string, id: string) {
		return join(this.#logs, chain, id);
	}

	/** The sessions of a chain in no order. */
	async load(chain: string) {
		const directory = join(this.#cache, chain);
		const names = await sessionsIn(directory);
		const [reached, ...entries] = await Promise.all([
			readReached(join(directory, REACHED)),
			...names.values().map(async id => {
				const entry = await this.#readEntry(chain, id);
				return entry ?? id;
			}),
		]);
		const sessions: StoredEntry[] = [];
		const broken: string[] = [];
		for (const entry of entries) {
			if (typeof entry === 'string') broken.push(entry);
			else sessions.push(entry);
		}
		return {
			sessions,
			reached,
			broken,
		} satisfies StoredChain<StoredEntry>;
	}

	/** The Blocked Attempts of the conversation that ends with `chain`. */
	async loadBlocked(chain: string) {
		const directory = join(this.#cache, chain, BLOCKED);
		const files = await entriesOf(directory);
		const records = await Promise.all(
			files.map(async ({ name }) => await readJson(join(directory, name), BlockedRecord)),
		);
		return records.filter(record => typeof record !== 'undefined');
	}

	/** Two machines that record the same Attempt write the same file. */
	async addBlocked(chain: string, { session, state, scores }: BlockedRecord) {
		const content = { session, state, scores };
		const name = `${digestValue(content)}${JSON_FILE}`;
		await this.#replace(
			join(this.#cache, chain, BLOCKED, name),
			`${JSON.stringify(content)}\n`,
		);
	}

	/**
	 * Stores a new session. The entry moves into place last. A reader thus never sees an entry whose
	 * other parts are missing.
	 */
	async add(
		{ chain, id }: { readonly chain: string; readonly id: string },
		fill: (staged: StagedSession) => Promise<FilledSession>,
	) {
		await using staged = new StagedPath(join(this.#staging, id));
		const entry = join(staged.path, '+entry');
		const parts = {
			evidence: join(staged.path, EVIDENCE),
			resume: join(staged.path, '+resume'),
		};
		await settleAll([entry, parts.evidence].map(async path => await makeDirectory(path)));

		const { session, hasGitFile, resumable } = await fill(parts);
		await writeJson(join(entry, SESSION), session);

		const directory = join(this.#cache, chain, id);
		await using rollback = new AsyncDisposableStack();
		if (hasGitFile) {
			// Git would commit only a part of it.
			const destination = join(this.#evidence, chain, id);
			await place(parts.evidence, destination, rollback);
		} else {
			await move(parts.evidence, join(entry, EVIDENCE));
		}
		if (resumable) await place(parts.resume, this.resumeOf(id), rollback);
		await place(entry, directory);

		// Publication transfers ownership of the private parts to the stored Session.
		rollback.move();

		// The invocation reads the session as every later one does.
		const read = await this.#readEntry(chain, id);
		if (typeof read?.evidence === 'undefined') {
			throw new TypeError(`Invalid stored session \`${id}\`.`);
		}
		return read;
	}

	async #readEntry(chain: string, id: string) {
		const directory = join(this.#cache, chain, id);
		const [session, scores, evidence] = await Promise.all([
			readStored(join(directory, SESSION), StoredSession, this.#restore),
			entriesOf(join(directory, SCORES)),
			this.#readDetails(chain, id),
		]);
		if (typeof session === 'undefined') return;

		const digests = new Set<string>();
		for (const { name } of scores) {
			if (name.endsWith(JSON_FILE)) digests.add(name.slice(0, -JSON_FILE.length));
		}

		const entry = entryOf({ id, chain, directory, session, scores: digests });
		return typeof evidence === 'undefined' ? entry : withDetails(entry, evidence);
	}

	/** Evidence without readable details counts as absent. */
	async #readDetails(chain: string, id: string) {
		const directory = await this.#findEvidence(chain, id);
		if (typeof directory === 'undefined') return;

		const { details: file } = filesOf(directory);
		const details = await readStored(file, SessionDetails, this.#restore);
		if (typeof details !== 'undefined') return { directory, ...details };
	}

	async #findEvidence(chain: string, id: string) {
		for (const directory of [
			join(this.#cache, chain, id, EVIDENCE),
			join(this.#evidence, chain, id),
		]) {
			// oxlint-disable-next-line no-await-in-loop -- few sessions have evidence outside the cache
			if (await exists(directory)) return directory;
		}
	}

	/** What the next message after the Session continues. */
	resumeOf(id: string) {
		return join(this.#resume, id);
	}

	/**
	 * Absent when no grader with this digest scored the session or when the score is unreadable. Its
	 * texts are withheld when this machine lacks the evidence.
	 */
	static async readScore<Value>(
		{ directory, evidence }: Pick<StoredEntry, 'directory' | 'evidence'>,
		digest: string,
		schema: z.ZodType<Value>,
		restore: PathMap,
	) {
		const shared = await readStored(scoreOf(join(directory, SCORES), digest), schema, restore);
		if (typeof shared === 'undefined' || typeof evidence === 'undefined') return shared;

		const { scores } = filesOf(evidence.directory);
		const full = await readStored(scoreOf(scores, digest), schema, restore);
		return full ?? shared;
	}

	/** Only a fresh grade of local Evidence writes a score. The caller holds the lock of the chain. */
	async writeScore(
		{ directory }: Pick<StoredEntry, 'directory'>,
		{ directory: evidence }: StoredEvidence,
		{ digest, shared, full }: WrittenScore,
	) {
		// A reader takes the shared score as the proof that the other one is complete.
		const { scores } = filesOf(evidence);
		await this.#replace(scoreOf(scores, digest), full);
		await this.#replace(scoreOf(join(directory, SCORES), digest), shared);
	}

	/** Only an unreadable file is at the path. */
	async #replace(file: string, text: string) {
		await using staged = new StagedPath(join(this.#staging, crypto.randomUUID()));
		await Promise.all([makeDirectory(dirname(file)), makeDirectory(this.#staging)]);
		await writeFile(staged.path, text);
		await removeTree(file);
		await move(staged.path, file);
	}

	/**
	 * Deletes sessions of a chain that stays in use. It also deletes every unreadable session. It
	 * keeps a record of what the sessions reached. An edit of such a file must still rule out the
	 * sessions that ran before it. Returns what is left.
	 */
	async prune(
		key: string,
		chain: StoredChain<StoredEntry>,
		keep: (entry: StoredEntry) => boolean,
	) {
		const { true: sessions = [], false: dropped = [] } = Object.groupBy(chain.sessions, entry =>
			keep(entry) ? 'true' : 'false',
		);
		const ids = [...dropped.map(({ id }) => id), ...chain.broken];
		if (ids.length === 0) return chain;

		const reached = reachOf(chain);
		// An interrupted write loses nothing. The sessions move away only after it.
		if (reached.size > 0) {
			const { digest, content } = encodeReach(reached);
			const directory = join(this.#cache, key, REACHED);
			await makeDirectory(directory);
			await writeFile(join(directory, `${digest}${JSON_FILE}`), content);
		}
		await this.delete(ids.map(id => join(this.#cache, key, id)));
		return { sessions, reached, broken: [] } satisfies StoredChain<StoredEntry>;
	}

	/** Each entry first moves away. No reader thus sees half of one. */
	async delete(paths: Iterable<string>) {
		await makeDirectory(this.#staging);
		await forEachInPool(paths, async path => {
			await using deleting = new StagedPath(join(this.#staging, crypto.randomUUID()));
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
		const local = await existing([this.#evidence, this.#resume]);
		return [...shared.flat(), ...local];
	}

	/** The parts of a session whose record is gone. */
	async listOrphans() {
		const chains = await this.listChains();
		const lists = await Promise.all(
			chains.map(async ({ directory }) => await sessionsIn(directory)),
		);
		const ids = new Set([REACHED, BLOCKED, ...lists.flat()]);
		const entries = await entriesOf(this.#evidence);
		const evidence = directoriesOf(entries).map(chain => join(this.#evidence, chain));
		const parents = [this.#resume, ...evidence, ...chains.map(({ directory }) => directory)];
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
		const entries = await entriesOf(this.#cache);
		const names = directoriesOf(entries);
		return names.map(key => ({ key, directory: join(this.#cache, key) }));
	}

	/** The number of sessions of a chain with the unreadable ones. */
	async count(chain: string) {
		const { length } = await sessionsIn(join(this.#cache, chain));
		return length;
	}
}

/**
 * Only a record makes a session. Git keeps the ignored evidence of a session that another branch
 * lacks. The rest of such a directory says nothing about what the chain reached.
 */
async function sessionsIn(directory: string) {
	const ids: string[] = [];
	const entries = await entriesOf(directory);
	await forEachInPool(directoriesOf(entries), async id => {
		if (await exists(join(directory, id, SESSION))) ids.push(id);
	});
	return ids;
}

async function existing(paths: readonly string[]) {
	const found: string[] = [];
	await forEachInPool(paths, async path => {
		if (await exists(path)) found.push(path);
	});
	return found;
}

async function exists(path: string) {
	const entry = await ifExists(async () => await stat(path));
	return typeof entry !== 'undefined';
}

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

type EntryParts = Pick<StoredEntry, 'id' | 'chain' | 'directory' | 'session' | 'scores'>;

function entryOf({ id, chain, directory, session, scores }: EntryParts) {
	const { startedAt, state, observed } = session;
	const entry: StoredEntry = {
		id,
		chain,
		startedAt,
		completed: statusOf(session.session.errors) === 'completed',
		state,
		observed,
		directory,
		scores,
		session,
	};
	return entry;
}

interface FoundDetails extends SessionDetails {
	readonly directory: string;
}

/** The entry with the texts that its record withholds. */
function withDetails(
	entry: StoredEntry,
	{ directory, ddl, changes, errors, pessimized, disclosed }: FoundDetails,
) {
	const { session } = entry;
	return {
		...entry,
		evidence: { directory, ddl, changes },
		session: { ...session, session: { ...session.session, errors }, pessimized, disclosed },
	} satisfies StoredEntry;
}

function scoreOf(scores: string, digest: string) {
	return join(scores, `${digest}${JSON_FILE}`);
}

async function place(from: string, to: string, rollback?: AsyncDisposableStack) {
	await makeDirectory(dirname(to));
	await move(from, to);
	rollback?.defer(move.bind(null, to, from));
}

async function makeDirectory(path: string) {
	await mkdir(path, { recursive: true });
}

/** The entries of `directory` with their file types; none when it is missing. */
async function entriesOf(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return entries ?? [];
}

function directoriesOf(entries: Iterable<Dirent>) {
	const names: string[] = [];
	for (const entry of entries) if (entry.isDirectory()) names.push(entry.name);
	return names;
}
