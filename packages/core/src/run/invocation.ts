import type { DatabaseAdapter } from '#adapter/database.ts';
import type { Runtime } from '#contract/runtimes.ts';

import type { Sandbox, ToolListing } from './agent/index.ts';
import type { Condition } from './condition.ts';
import type { Server, Case, Turn } from './discover/index.ts';
import type { Recording } from './history/index.ts';
import type { Homes } from './homes.ts';
import type { ChainLocks } from './lock/index.ts';
import type { Memo } from './memo.ts';
import type { ExcerptIndex } from './observe/index.ts';
import type { PathTrie } from './observe/mention.ts';
import type { TurnJob } from './plan/index.ts';
import type { ScopedCopy } from './plugin/index.ts';
import type { Slots } from './schedule.ts';
import type { Settings } from './settings.ts';
import type { HarnessVersions } from './stale.ts';
import type { StartCopy, StartOrigin } from './starts.ts';
import type { ChainGeneration, Store } from './store.ts';

/** A copy of a plugin with its plugin scope for the harness. Observation finds its files through the trie and their excerpts through the index. */
export interface ObservedCopy extends ScopedCopy {
	readonly trie: PathTrie;
	readonly index: ExcerptIndex;
}

/** A fake server with the digest of its directory and of the modules that it imports from elsewhere. */
export interface DigestedServer {
	readonly server: Server;
	readonly digest: string;
}

export interface Invocation {
	/** The project directory, which holds `.ascendo/`. */
	readonly root: string;
	/** The temporary directory of the invocation, which holds the plugin copy and every home. */
	readonly directory: string;
	readonly settings: Settings;
	/** The Runtime of the harness of the agent sessions, which its graders read. */
	readonly runtime: Runtime;
	/** Every plugin of the plugin source with the scope of this harness by name. A session loads the plugins of its set. */
	readonly plugins: ReadonlyMap<string, ObservedCopy>;
	/** The current digest of each excerpt and each whole plugin (`<plugin>:*`), which stored observations must match. */
	readonly digests: ReadonlyMap<string, string>;
	/** Every fake server of the suite and its digest by server ID. */
	readonly servers: ReadonlyMap<string, DigestedServer>;
	/** The conditions whose selected chains replace their stored generations. */
	readonly refreshConditions: ReadonlySet<Condition>;
	readonly sandbox: Sandbox;
	/** The schema layer of the fake servers; without one, user code receives the SQLite databases. */
	readonly database: DatabaseAdapter | undefined;
	readonly store: Store;
	/** The slots of the one scheduler of the invocation as this harness sees them. */
	readonly scheduler: Slots;
	/** The home of each session key, which its runs take turns in. */
	readonly homes: Homes;
	/** The directory of the homes of the judges of each attempt. */
	readonly judges: string;
	/** The directory of the copy of each recording that later turns and cases resume. */
	readonly recordingCopies: string;
	readonly signal: AbortSignal;
	/** No key covers them, so that an upgrade reuses the store and marks what it reuses as stale. */
	readonly versions: HarnessVersions;
	readonly templates: Memo<Server, Promise<Uint8Array>>;
	/** `tools/list` of the fake server, which converts every schema to JSON Schema. */
	readonly listings: Memo<Server, ToolListing>;
	/** The copy of the start of each selected case, or of the conversation that the case continues. */
	readonly starts: ReadonlyMap<StartOrigin, StartCopy>;
	readonly graderDigests: Memo<Case, Promise<string>>;
	/**
	 * The lock of each chain of sessions by its chain key with the generation that every attempt of
	 * the chain uses. The chain key covers everything that the choice depends on. The first choice
	 * thus holds for all.
	 */
	readonly generations: ChainLocks<ChainGeneration>;
	/** The digest of a `.ts` grader with `cache` by its file. */
	readonly checkDigests: Memo<string, Promise<string>>;
	/** Several cases can continue one turn, which still records once per condition. */
	readonly recordings: Memo<TurnJob<Turn>, Promise<Recording>>;
}
