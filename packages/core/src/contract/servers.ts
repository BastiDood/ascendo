import type { DatabaseSync } from 'node:sqlite';

import type { DatabaseAdapter } from '#database.ts';

import type { AdapterSettings } from './settings.ts';

/** Augmented by the generated `.ascendo/+local/+types/+servers.d.ts`: server stem -> schema module, rows, and tool modules. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Servers {}

export type ServerName = 'config' extends keyof Register ? Extract<keyof Servers, string> : string;

/** The default export of the Suite configuration registered by `asc sync`. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Register {}

interface SuiteRegistration<Config> {
	readonly config: Config;
}

interface DatabaseConfig<Handle> {
	readonly database: DatabaseAdapter<Handle, AdapterSettings>;
}

type ConfiguredDatabase<Config> =
	Config extends DatabaseConfig<infer Handle>
		? Handle
		: 'database' extends keyof Config
			? never
			: DatabaseSync;

/** The Suite database shared by Tool handlers, Resource readers, and Graders. */
export type Database =
	Register extends SuiteRegistration<infer Config> ? ConfiguredDatabase<Config> : never;
