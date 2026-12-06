import type { DatabaseAdapter } from '#adapter/database.ts';

import type { Sandbox, ToolListing } from './agent/index.ts';
import type { Server, Case, Turn } from './discover/index.ts';
import type { Generation } from './generation.ts';
import type { Recording } from './history/index.ts';
import type { Homes } from './homes.ts';
import type { Memo } from './memo.ts';
import type { TurnJob } from './plan/index.ts';
import type { PluginCopy } from './plugin/index.ts';
import type { Slots } from './schedule.ts';
import type { Settings } from './settings.ts';
import type { HarnessVersions } from './stale.ts';
import type { StartCopy, StartOrigin } from './starts.ts';
import type { Store } from './store.ts';

export interface Invocation {
	/** The project directory, which holds `.ascendo/`. */
	readonly root: string;
	readonly settings: Settings;
	/** Every plugin of the plugin source, by name; a session loads the plugins of its set. */
	readonly plugins: ReadonlyMap<string, PluginCopy>;
	/** The digest of `+servers/`. */
	readonly servers: string;
	/** Starts a new generation of every chain and every turn, so that everything runs again. */
	readonly force: boolean;
	readonly sandbox: Sandbox;
	/** The schema layer of the fake servers; without one, user code receives the SQLite databases. */
	readonly database: DatabaseAdapter | undefined;
	readonly store: Store;
	/** The slots of the one scheduler of the invocation, as this harness sees them. */
	readonly scheduler: Slots;
	/** The home of each session key, which its runs take turns in. */
	readonly homes: Homes;
	/** The directory of the homes of the judges of each attempt. */
	readonly judges: string;
	readonly signal: AbortSignal;
	/** No key covers them, so that an upgrade reuses the store and marks what it reuses as stale. */
	readonly versions: HarnessVersions;
	readonly templates: Memo<Server, Promise<Uint8Array>>;
	/** `tools/list` of the fake server, which converts every schema to JSON Schema. */
	readonly listings: Memo<Server, ToolListing>;
	/** The copy of the start of each selected case, or of the conversation that the case continues. */
	readonly starts: ReadonlyMap<StartOrigin, StartCopy>;
	readonly graderDigests: Memo<Case, Promise<string>>;
	/** The generation of each chain of sessions, by its chain key, which every attempt of the chain uses. */
	readonly generations: Memo<string, Promise<Generation>>;
	/** The digest of a `.ts` grader with `cache`, by its file. */
	readonly checkDigests: Memo<string, Promise<string>>;
	/** Several cases can continue one turn, which still records once per condition. */
	readonly recordings: Memo<TurnJob<Turn>, Promise<Recording>>;
}
