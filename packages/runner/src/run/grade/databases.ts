import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';

import {
	DATABASES,
	evidenceElement,
	type DatabaseEvidence,
	type EvidenceIndex,
	type Source,
} from './evidence.ts';

interface Inputs {
	readonly ddl: Readonly<Record<string, string>>;
	readonly world: readonly {
		readonly server: { readonly id: string; readonly sql?: string };
	}[];
	readonly snapshots: { readonly get: (id: string) => Promise<Buffer> };
}

interface FinalDatabase {
	readonly id: string;
	readonly sql?: string | undefined;
	readonly ddl?: string | undefined;
	readonly bytes: Buffer;
}

/** Only the connected Fake Servers of the Attempt can contribute files. */
export async function databaseEvidence({ ddl, world, snapshots }: Inputs) {
	const definitions = new Map(Object.entries(ddl));

	const sources = await settleAll(
		world.map(async ({ server: { id, sql } }) => ({
			id,
			sql,
			ddl: definitions.get(id),
			bytes: await snapshots.get(id),
		})),
	);

	return projectDatabases(sources);
}

export interface DatabaseProjection {
	readonly databases: Extract<EvidenceIndex['databases'], { available: true }>;
	readonly schemaPrompt: string;
	readonly files: ReadonlyMap<string, string | Buffer>;
}

/** Build paths, prompts, and digests from the same ordered values. */
export function projectDatabases(sources: readonly FinalDatabase[]) {
	const files = new Map<string, string | Buffer>();
	let schemaPrompt = '';
	const entries: [string, DatabaseEvidence][] = [];
	for (const [index, { id, sql, ddl, bytes }] of sources.entries()) {
		const root = `${DATABASES}/${index}`;
		const snapshot = `${root}/+snapshot.sqlite`;
		files.set(snapshot, bytes);

		const parts = [ddl, sql].filter(part => typeof part !== 'undefined');
		let schema: Source<string>;
		if (parts.length === 0) {
			schema = { available: false, reason: 'No schema was defined.' };
		} else {
			const path = `${root}/+schema.sql`;
			const text = parts.join('\n');
			files.set(path, text);
			schema = { available: true, value: path };
			schemaPrompt += `\n${evidenceElement(`${id} ${path}`, text)}`;
		}

		entries.push([id, { snapshot, schema }]);
	}

	const databases = {
		available: true,
		value: Object.fromEntries(entries),
	} as const;

	return {
		databases,
		schemaPrompt,
		files,
	} satisfies DatabaseProjection;
}

export async function writeDatabases(cwd: string, { files }: DatabaseProjection) {
	const roots = new Set(files.keys().map(path => dirname(path)));

	await settleAll(
		roots.values().map(async root => await mkdir(join(cwd, root), { recursive: true })),
	);

	await settleAll(
		files.entries().map(async ([path, data]) => await writeFile(join(cwd, path), data)),
	);
}
