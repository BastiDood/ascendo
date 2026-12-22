import type { Dirent } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import type { WorkspaceChange } from '@ascendo/core';
import type { ExcerptId } from '@ascendo/core/harness';
import { z } from 'zod';

import {
	cacheDirectory,
	evidenceDirectory,
	locksDirectory,
	logsDirectory,
	recordingsDirectory,
	stagingDirectory,
} from '#artifacts.ts';

import { digestValue } from './digest/index.ts';
import { filesOf } from './evidence/files.ts';
import {
	ifExists,
	move,
	readJson,
	readStored,
	removeTree,
	StagedPath,
	writeJson,
} from './files.ts';
import type { PathMap } from './paths/index.ts';
import { forEachInPool } from './pool/index.ts';
import {
	ObservedDigests,
	StoredDisclosure,
	StoredPessimization,
	reachOf,
	type ReusableSession,
	type StoredChain,
} from './reuse.ts';
import { SessionDescription, statusOf } from './session.ts';

const Change = z.strictObject({
	path: z.string(),
	status: z.enum(['created', 'modified', 'deleted']),
}) satisfies z.ZodType<WorkspaceChange>;

const SESSION = 'session.json';
const SCORES = 'scores';
const EVIDENCE = 'evidence';
/** It is beside the IDs of the sessions. */
const REACHED = '+reached';
const JSON_FILE = '.json';

/** Stands for a text that quotes a session or a grader in what every teammate gets. */
export const WITHHELD = 'This machine does not have this text.';

/**
 * What the reuse rule and the verdicts read of a session. It never changes. A team shares it by
 * default. `WITHHELD` replaces every quoted text.
 */
export const StoredSession = z.strictObject({
	/** An ISO instant. */
	startedAt: z.string(),
	platform: z.string(),
	/** The ID of the recorded session that this one continues. */
	continues: z.string().exactOptional(),
	/** The harness versions that ran the session and recorded the turns that it continues. */
	versions: z.tuple([z.string()], z.string()).readonly(),
	session: SessionDescription,
	/** The excerpts that fired, which the report names after the triggers of the case. */
	triggers: z.array(
		z.templateLiteral([
			z.string(),
			':',
			z.enum(['file', 'front', 'body']),
			':',
			z.string(),
		]) satisfies z.ZodType<ExcerptId>,
	),
	/** The digest of each dependency that the session could have reached. */
	state: z.record(z.string(), z.string()),
	/** The dependencies that the session reached. */
	observed: ObservedDigests,
	/** Each plugin that the session observed whole. Each entry gives the reason. A call or a line of an output that caused it is its cause. */
	pessimized: z.array(StoredPessimization).readonly(),
	/** Each mention of scripts that `dangerouslyDeclaredReads` declares in the session. */
	disclosed: z.array(StoredDisclosure).readonly(),
});
export type StoredSession = Readonly<z.infer<typeof StoredSession>>;

/** The rest of the record. It is a part of the evidence, which can stay on this machine. */
export const SessionDetails = z.strictObject({
	/** The generated definitions of each Fake Server database. */
	ddl: z.record(z.string(), z.string()),
	changes: z.array(Change),
	errors: z.array(z.string()),
	pessimized: StoredSession.shape.pessimized,
	disclosed: StoredSession.shape.disclosed,
});
export type SessionDetails = Readonly<z.infer<typeof SessionDetails>>;

export interface StoredEvidence extends Pick<SessionDetails, 'ddl' | 'changes'> {
	readonly directory: string;
}

const Reached = z.array(z.string());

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
	readonly recording: string;
}

interface ScoreTexts {
	/** The score without what a grader wrote. */
	readonly shared: string;
	readonly full: string;
}

interface FilledSession {
	readonly session: StoredSession;
	/** The evidence names neither the machine nor its user. */
	readonly shareable: boolean;
	/** The session is a turn that later sessions continue. */
	readonly recorded: boolean;
}

/**
 * The sessions of one harness. A session is an entry with a random ID below the key of its chain.
 * Nothing changes an entry except a new score. The entries can thus come from several machines.
 */
export class Store {
	readonly #cache: string;
	readonly #evidence: string;
	readonly #recordings: string;
	readonly #locks: string;
	readonly #logs: string;
	readonly #staging: string;
	readonly #restore: PathMap;

	/** Only a reader that shows the paths of a session needs `restore`. */
	constructor(root: string, harness: string, restore: PathMap = text => text) {
		this.#cache = join(cacheDirectory(root), harness);
		this.#evidence = join(evidenceDirectory(root), harness);
		this.#recordings = join(recordingsDirectory(root), harness);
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
		const [reached, entries] = await Promise.all([
			readReached(join(directory, REACHED)),
			Promise.all(names.map(async id => await this.#readEntry(chain, id))),
		]);
		const sessions: StoredEntry[] = [];
		const broken: string[] = [];
		for (const [index, entry] of entries.entries()) {
			const id = names[index];

			if (typeof entry !== 'undefined') sessions.push(entry);
			else if (typeof id !== 'undefined') broken.push(id);
		}
		return {
			sessions,
			reached,
			broken,
		} satisfies StoredChain<StoredEntry>;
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
		const entry = join(staged.path, 'entry');
		const parts = {
			evidence: join(staged.path, 'evidence'),
			recording: join(staged.path, 'recording'),
		};
		await settleAll([entry, parts.evidence].map(async path => await makeDirectory(path)));

		const { session, shareable, recorded } = await fill(parts);
		await writeJson(join(entry, SESSION), session);

		const directory = join(this.#cache, chain, id);
		await place(
			parts.evidence,
			shareable ? join(entry, EVIDENCE) : join(this.#evidence, chain, id),
		);
		if (recorded) await place(parts.recording, this.recordingOf(id));
		await place(entry, directory);

		// The invocation reads the session as every later one does.
		const read = await this.#readEntry(chain, id);
		if (typeof read?.evidence === 'undefined') {
			throw new TypeError(`Invalid stored session \`${id}\`.`);
		}
		return read;
	}

	/** What continues a recorded turn. */
	recordingOf(id: string) {
		return join(this.#recordings, id);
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
		return (await readStored(scoreOf(scores, digest), schema, restore)) ?? shared;
	}

	/** The caller holds the lock of the chain. */
	async writeScore(
		{ directory, evidence }: Pick<StoredEntry, 'directory' | 'evidence'>,
		digest: string,
		{ shared, full }: ScoreTexts,
	) {
		// A reader takes the shared score as the proof that the other one is complete.
		if (typeof evidence !== 'undefined') {
			const { scores } = filesOf(evidence.directory);
			await this.#replace(scoreOf(scores, digest), full);
		}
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
	 * Deletes sessions of a chain that stays in use, and every unreadable one. It keeps what they
	 * reached. An edit of such a file must still rule out the sessions that ran before it. Returns
	 * what is left.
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
		if (reached.size > 0) {
			const sorted = reached.values().toArray().sort();
			const directory = join(this.#cache, key, REACHED);
			await makeDirectory(directory);
			await writeJson(join(directory, `${digestValue(sorted)}${JSON_FILE}`), sorted);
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

	/** Everything that quotes a session, and what continues the recorded turns. The scores stay. */
	async listTranscripts() {
		const chains = await this.listChains();
		const shared = await Promise.all(
			chains.map(async ({ directory }) => {
				const ids = await sessionsIn(directory);
				const paths = ids.map(id => join(directory, id, EVIDENCE));
				return await existing(paths);
			}),
		);
		const local = await existing([this.#evidence, this.#recordings]);
		return [...shared.flat(), ...local];
	}

	/** The parts of a session whose record is gone. */
	async listOrphans() {
		const chains = await this.listChains();
		const lists = await Promise.all(
			chains.map(async ({ directory }) => await sessionsIn(directory)),
		);
		const ids = new Set([REACHED, ...lists.flat()]);
		const evidence = directoriesOf(await entriesOf(this.#evidence)).map(chain =>
			join(this.#evidence, chain),
		);
		const parents = [
			this.#recordings,
			...evidence,
			...chains.map(({ directory }) => directory),
		];
		const orphans: string[] = [];
		await Promise.all(
			parents.map(async parent => {
				for (const id of directoriesOf(await entriesOf(parent))) {
					if (!ids.has(id)) orphans.push(join(parent, id));
				}
			}),
		);
		return orphans;
	}

	/** The key and the directory of each chain. */
	async listChains() {
		const names = directoriesOf(await entriesOf(this.#cache));
		return names.map(key => ({ key, directory: join(this.#cache, key) }));
	}
}

/**
 * Only a record makes a session. Git keeps the ignored evidence of a session that another branch
 * lacks. The rest of such a directory says nothing about what the chain reached.
 */
async function sessionsIn(directory: string) {
	const ids: string[] = [];
	await forEachInPool(directoriesOf(await entriesOf(directory)), async id => {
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
	return typeof (await ifExists(async () => await stat(path))) !== 'undefined';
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

async function place(from: string, to: string) {
	await makeDirectory(dirname(to));
	await move(from, to);
}

async function makeDirectory(path: string) {
	await mkdir(path, { recursive: true });
}

/** The entries of `directory` with their file types; none when it is missing. */
async function entriesOf(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return entries ?? [];
}

function directoriesOf(entries: readonly Dirent[]) {
	const names: string[] = [];
	for (const entry of entries) if (entry.isDirectory()) names.push(entry.name);
	return names;
}
