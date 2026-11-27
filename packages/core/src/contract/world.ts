import type { InferInsertModel } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { ConditionalKeys } from 'type-fest';

import type { Servers } from './servers.ts';

export type Rows<Schema> = {
	readonly [K in ConditionalKeys<Schema, SQLiteTable>]?: Schema[K] extends infer Table extends
		SQLiteTable
		? readonly InferInsertModel<Table>[]
		: never;
};

export interface Fault {
	readonly attempt?: number;
	readonly error: string;
}

export type Faults<S extends keyof Servers> = {
	readonly [T in keyof Servers[S]['tools']]?: readonly Fault[];
};

export interface ServerWorld<S extends keyof Servers> {
	readonly rows?: Rows<Servers[S]['schema']>;
	readonly faults?: Faults<S>;
}

/** The default export of a case's `+world.ts`; files under `+workspace/` complete the world. */
export type World = {
	readonly [S in keyof Servers]?: ServerWorld<S>;
};
