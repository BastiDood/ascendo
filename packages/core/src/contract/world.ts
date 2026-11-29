import type { Servers } from './servers.ts';

export interface Fault {
	readonly attempt?: number;
	readonly error: string;
}

export type Faults<S extends keyof Servers> = {
	readonly [T in keyof Servers[S]['tools']]?: readonly Fault[];
};

export interface ServerWorld<S extends keyof Servers> {
	/** The rows of each table, which the database adapter of the suite types and inserts. */
	readonly rows?: Servers[S]['rows'];
	readonly faults?: Faults<S>;
}

/** The default export of a case's `+world.ts`; files under `+workspace/` complete the world. */
export type World = {
	readonly [S in keyof Servers]?: ServerWorld<S>;
};
