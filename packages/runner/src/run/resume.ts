import { link, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { once, settleAll } from '@ascendo/adapter/settle';
import type { ContinuedHistory, ResumableHistory } from '@ascendo/core/harness';
import { z } from 'zod';

import { copyTree, readJson, writeJson } from './files.ts';
import { Totals } from './session.ts';
import { databasesIn, hashWorkspace, linkDatabases, type WorldState } from './snapshot.ts';

const META = '+resume.json';
const HISTORY = '+history.jsonl';
const WORKSPACE = '+workspace';
const DATABASES = '+databases';

/**
 * What a recorded history depends on besides the account. The history names the directories of its
 * invocation. The harness writes the prompt before it.
 */
const Context = z.strictObject({
	/** The temporary directory of the invocation. */
	invocation: z.string(),
	/** The version of the harness. */
	version: z.string(),
});
export type ResumeContext = Readonly<z.infer<typeof Context>>;

const Meta = z.strictObject({
	...Context.shape,
	/** The ID of the history. */
	id: z.string(),
	/** The directories of each session that recorded a part of the history, the latest first. */
	places: z.array(z.strictObject({ cwd: z.string(), state: z.string() })),
	/** What the recorded session reported, which every session that continues it reports again. */
	carried: Totals,
});
type Meta = Readonly<z.infer<typeof Meta>>;

interface ResumeRequest extends ResumeContext {
	/** Every Fake Server that the next session needs. */
	readonly servers: readonly string[];
	readonly fresh: boolean;
}

/**
 * What continues a recorded turn. The provider drops the reasoning of the history for another
 * account and after any change before it. It thus stays on the machine that recorded it.
 */
export class ResumeData {
	readonly carried: Totals;
	readonly places: Meta['places'];
	readonly databases: string;
	/** This invocation recorded the turn. */
	readonly fresh: boolean;
	readonly #directory: string;
	#lost = false;

	readonly history: ContinuedHistory;
	/** The workspace at the end of the turn with the hash of each file. */
	readonly workspace: () => Promise<{
		readonly directory: string;
		readonly hashes: ReadonlyMap<string, string>;
	}>;

	constructor(directory: string, { id, places, carried }: Meta, fresh: boolean) {
		this.fresh = fresh;
		this.#directory = directory;
		this.carried = carried;
		this.places = places;
		this.databases = join(directory, DATABASES);
		this.history = { id, places, file: join(directory, HISTORY) };
		this.workspace = once(async () => {
			const workspace = join(directory, WORKSPACE);
			return { directory: workspace, hashes: await hashWorkspace(workspace) };
		});
	}

	/** Absent when the recorded context differs or when a file is missing. The turn then records again. */
	static async open(directory: string, { servers, fresh, ...context }: ResumeRequest) {
		const meta = await readJson(join(directory, META), Meta);
		if (meta?.invocation !== context.invocation || meta.version !== context.version) return;

		const stored = await databasesIn(join(directory, DATABASES));
		if (servers.every(server => stored.has(server))) {
			return new ResumeData(directory, meta, fresh);
		}
	}

	/** The provider no longer accepts the history. It never accepts it again. */
	get lost() {
		return this.#lost;
	}

	/** No later session continues the history. One that already copies it still finds its files. */
	async lose() {
		this.#lost = true;
		await rm(join(this.#directory, META), { force: true });
	}
}

export interface RecordedTurn extends Pick<WorldState, 'workspace'> {
	/** The databases in the evidence of the turn. */
	readonly databases: string;
	readonly context: ResumeContext;
	/** Its file must be on the volume of the Store and never change. */
	readonly history: ResumableHistory;
	readonly places: Meta['places'];
	readonly carried: Totals;
}

export async function writeResume(
	directory: string,
	{ context, history: { id, file }, places, carried, workspace, databases }: RecordedTurn,
) {
	await mkdir(directory, { recursive: true });
	await settleAll([
		writeJson(join(directory, META), { ...context, id, places, carried } satisfies Meta),
		// One file on disk. It stays when `asc clean` deletes the raw logs.
		link(file, join(directory, HISTORY)),
		copyTree(workspace, join(directory, WORKSPACE)),
		linkDatabases(databases, join(directory, DATABASES)),
	]);
}
