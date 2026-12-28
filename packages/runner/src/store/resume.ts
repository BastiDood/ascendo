import { link, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { dictionary } from '@ascendo/adapter/dictionary';
import { settleAll } from '@ascendo/adapter/settle';
import type { ContinuedHistory, ResumableHistory } from '@ascendo/core/harness';
import { z } from 'zod';

import { copyTree, readJson, writeJson } from '#files/index.ts';
import { Totals } from '#session/index.ts';
import { hashWorkspace, linkDatabases, type WorldState } from '#snapshots/index.ts';

/** The entry point of Resume Data. Its deletion ends the Resume Data. */
const RESUME = '+resume.json';
const HISTORY = '+history.jsonl';
const WORKSPACE = '+workspace';
const DATABASES = '+databases';

type RecordedContext = Readonly<z.infer<typeof Context>>;
/**
 * What a stored history depends on besides the account. The history names the directories of its
 * invocation. The harness writes the prompt before it.
 */
const Context = z.strictObject({
	/** The temporary directory of the invocation. */
	invocation: z.string(),
	/** The version of the harness. */
	version: z.string(),
});

type ResumeMetaInput = z.input<typeof Meta>;
type ResumeMeta = Readonly<z.infer<typeof Meta>>;
const Meta = z.strictObject({
	...Context.shape,
	/** The ID of the history. */
	id: z.string(),
	/** The directories of each session that wrote a part of the history, the latest first. */
	places: z.array(z.strictObject({ cwd: z.string(), state: z.string() })),
	/** What the session reported. The next one reports it again. */
	carried: z.strictObject({
		...Totals.shape,
		usage: dictionary(Totals.shape.usage.valueType),
	}),
});

/**
 * What the next message of an Attempt continues. The provider drops the reasoning of the history for another
 * account and after any change before it. It thus stays on the machine that ran the Session.
 */
export class ResumeData {
	readonly carried: Totals;
	readonly places: ResumeMeta['places'];
	readonly databases: string;
	readonly #directory: string;

	readonly history: ContinuedHistory;

	constructor(directory: string, { id, places, carried }: ResumeMeta) {
		this.#directory = directory;
		this.carried = carried;
		this.places = places;
		this.databases = join(directory, DATABASES);
		this.history = { id, places, file: join(directory, HISTORY) };
	}

	/** The workspace after the message with the hash of each file. */
	async workspace() {
		const directory = join(this.#directory, WORKSPACE);
		return { directory, hashes: await hashWorkspace(directory) };
	}

	/** Absent without the data or when the recorded context differs. */
	static async open(directory: string, context: ResumeContext) {
		const meta = await readResume(directory, context);
		if (typeof meta !== 'undefined') return new ResumeData(directory, meta);
	}
}

/** The provider never accepts the history again. No later session continues it. One that already copies it still finds its files. */
export async function loseResume(directory: string) {
	await rm(join(directory, RESUME), { force: true });
}

/** Absent without Resume Data or when it depends on another `context`. */
async function readResume(directory: string, context: ResumeContext) {
	const meta = await readJson(join(directory, RESUME), Meta);
	if (typeof meta !== 'undefined' && isUsable(meta, context)) return meta;
}

/** What a Session leaves for the next message. */
export interface ResumeSource extends Pick<WorldState, 'workspace'> {
	/** The databases in the evidence of the Session. */
	readonly databases: string;
	readonly context: RecordedContext;
	/** Its file must be on the volume of the Store and never change. */
	readonly history: ResumableHistory;
	readonly places: ResumeMeta['places'];
	readonly carried: Totals;
}

export async function writeResume(
	directory: string,
	{ context, history: { id, file }, places, carried, workspace, databases }: ResumeSource,
) {
	await mkdir(directory, { recursive: true });
	await settleAll([
		writeJson(join(directory, RESUME), {
			...context,
			id,
			places,
			carried: { ...carried, usage: Object.fromEntries(carried.usage) },
		} satisfies ResumeMetaInput),
		// One file on disk. It stays when `asc clean` deletes the raw logs.
		link(file, join(directory, HISTORY)),
		copyTree(workspace, join(directory, WORKSPACE)),
		linkDatabases(databases, join(directory, DATABASES)),
	]);
}

/** The listing does not know the temporary directory of the next Invocation. */
export interface ResumeContext extends Pick<RecordedContext, 'version'> {
	readonly invocation?: string;
}

/** Whether a Session can continue a history that was written in the `recorded` context. */
export function isUsable(recorded: RecordedContext, { invocation, version }: ResumeContext) {
	const isInPlace = typeof invocation === 'undefined' || recorded.invocation === invocation;
	return recorded.version === version && isInPlace;
}
