import type { DatabaseSync, DatabaseSyncOptions } from 'node:sqlite';

import type { JudgeDatabase } from '@ascendo/core/harness';

import { queryDatabase } from './query.ts';

export interface DatabaseInputs {
	readonly ddl: Readonly<Record<string, string>>;
	readonly world: readonly {
		readonly server: { readonly id: string; readonly sql?: string };
	}[];
	/** Each query opens the database of a Fake Server again. */
	readonly open: (server: string, options: DatabaseSyncOptions) => DatabaseSync;
}

/** Bind each query to a connected Fake Server. Reading its definition opens no database. */
export function judgeDatabases({ ddl, world, open }: DatabaseInputs) {
	if (world.length === 0) return;

	const databases = new Map<string, JudgeDatabase>();
	for (const {
		server: { id, sql },
	} of world) {
		const definition: string[] = [];
		const generated = ddl[id];
		if (Object.hasOwn(ddl, id) && typeof generated !== 'undefined' && generated !== '') {
			definition.push(generated);
		}

		if (typeof sql !== 'undefined') definition.push(sql);
		if (definition.length === 0) continue;

		databases.set(id, {
			definition,
			query: queryDatabase.bind(null, open.bind(null, id)),
		});
	}

	if (databases.size > 0) return databases;
}
