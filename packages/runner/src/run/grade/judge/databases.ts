import type { JudgeDatabase } from '@ascendo/core/harness';

import type { Snapshots } from '#run/snapshot.ts';

import { querySnapshot } from './databases/query.ts';

export interface DatabaseInputs {
	readonly ddl: Readonly<Record<string, string>>;
	readonly world: readonly {
		readonly server: { readonly id: string; readonly sql?: string };
	}[];
	readonly snapshots: Snapshots;
}

/** Bind each query to a connected Fake Server. Reading its definition needs no snapshot. */
export function judgeDatabases({ ddl, world, snapshots }: DatabaseInputs) {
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

		databases.set(id, { definition, query: queryDatabase.bind(null, snapshots, id) });
	}

	if (databases.size > 0) return databases;
}

async function queryDatabase(snapshots: DatabaseInputs['snapshots'], id: string, sql: string) {
	const bytes = await snapshots.get(id);
	return querySnapshot(bytes, sql);
}
