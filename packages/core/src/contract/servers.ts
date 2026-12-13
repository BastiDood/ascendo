import type { DatabaseSync } from 'node:sqlite';

import type { DatabaseAdapter } from '#adapter/database.ts';

/** Augmented by the generated `.ascendo/local/types/servers.d.ts`: server stem -> schema module, rows, and tool modules. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Servers {}

/** The default export of the Suite configuration registered by `asc sync`. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Register {}

interface SuiteRegistration<Config> {
	readonly config: Config;
}

interface DatabaseConfig<Handle> {
	readonly database: DatabaseAdapter<Handle>;
}

type ConfiguredDatabase<Config> =
	Config extends DatabaseConfig<infer Handle>
		? Handle
		: 'database' extends keyof Config
			? unknown
			: DatabaseSync;

/** The Suite database shared by Tool handlers, Resource readers, and Graders. */
export type Database =
	Register extends SuiteRegistration<infer Config> ? ConfiguredDatabase<Config> : DatabaseSync;
