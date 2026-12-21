import { hash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';

import { digestValue } from '#run/digest/index.ts';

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
	readonly credentials: readonly string[];
}

interface FinalDatabase {
	readonly id: string;
	readonly sql?: string | undefined;
	readonly ddl?: string | undefined;
	readonly bytes: Buffer;
}

/** Only the connected Fake Servers of the Attempt can contribute files. */
export async function databaseEvidence({ ddl, world, snapshots, credentials }: Inputs) {
	const definitions = new Map(Object.entries(ddl));

	const sources = await settleAll(
		world.map(async ({ server: { id, sql } }) => ({
			id,
			sql,
			ddl: definitions.get(id),
			bytes: await snapshots.get(id),
		})),
	);

	return projectDatabases(sources, credentials);
}

export interface DatabaseProjection {
	readonly databases: Extract<EvidenceIndex['databases'], { available: true }>;
	readonly digest: string;
	readonly schemaPrompt: string;
	readonly files: ReadonlyMap<string, string | Buffer>;
}

/** Build paths, prompts, and digests from the same ordered values. */
export function projectDatabases(
	sources: readonly FinalDatabase[],
	credentials: readonly string[],
) {
	const restricted = new Set(credentials);
	restricted.delete('');
	restricted.add('.ascendo/store');
	restricted.add(String.raw`.ascendo\store`);

	const files = new Map<string, string | Buffer>();
	let schemaPrompt = '';
	const entries: [string, Source<DatabaseEvidence>][] = [];
	for (const [index, { id, sql, ddl, bytes }] of sources.entries()) {
		// Replacing bytes in a SQLite image can corrupt its pages.
		if (containsRestrictedText(bytes, restricted)) {
			entries.push([
				id,
				{ available: false, reason: 'The snapshot contains restricted data.' },
			]);
			continue;
		}

		const root = `${DATABASES}/${index}`;
		const snapshot = `${root}/+snapshot.sqlite`;
		files.set(snapshot, bytes);

		const parts = [ddl, sql].filter(part => typeof part !== 'undefined');
		let schema: Source<string>;
		if (parts.length === 0) {
			schema = { available: false, reason: 'No schema was defined.' };
		} else if (parts.some(part => containsRestrictedText(part, restricted))) {
			schema = { available: false, reason: 'The schema contains restricted data.' };
		} else {
			const path = `${root}/+schema.sql`;
			const text = parts.join('\n');
			files.set(path, text);
			schema = { available: true, value: path };
			schemaPrompt += `\n${evidenceElement(`${id} ${path}`, text)}`;
		}

		entries.push([id, { available: true, value: { snapshot, schema } }]);
	}

	const databases = {
		available: true,
		value: Object.fromEntries(entries),
	} as const;

	const digest = digestValue({
		index: JSON.stringify(databases),
		files: Object.fromEntries(
			files.entries().map(([path, data]) => [path, hash('sha256', data)]),
		),
	});

	return {
		databases,
		digest,
		schemaPrompt,
		files,
	} satisfies DatabaseProjection;
}

/** SQLite stores its text encoding in the four bytes starting at offset 56. */
function containsRestrictedText(data: string | Buffer, restricted: ReadonlySet<string>) {
	for (const text of restricted) {
		if (data.includes(text)) return true;
		if (typeof data === 'string' || data.length < 60) continue;

		switch (data.readUInt32BE(56)) {
			case 2:
				if (data.includes(Buffer.from(text, 'utf16le'))) return true;
				break;

			case 3:
				if (data.includes(Buffer.from(text, 'utf16le').swap16())) return true;
				break;

			default:
				break;
		}
	}

	return false;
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
