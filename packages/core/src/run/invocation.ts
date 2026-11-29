import type { ToolListing } from './agent/index.ts';
import type { Server, Case, Turn } from './discover/index.ts';
import type { Recording } from './history/index.ts';
import type { Memo } from './memo.ts';
import type { TurnJob } from './plan/index.ts';
import type { Plugin } from './plugin/index.ts';
import type { Scheduler } from './schedule.ts';
import type { Sandbox } from './session.ts';
import type { Settings } from './settings.ts';
import type { Store } from './store.ts';
import type { Workspaces } from './workspaces.ts';

export interface SharedDigests {
	/** The Agent SDK version, which pins Claude Code. */
	readonly harness: string;
	/** The digest of each plugin of the plugin source, by name. */
	readonly plugins: ReadonlyMap<string, string>;
	readonly servers: string;
}

export interface Invocation {
	/** The project directory, which holds `.ascendo/`. */
	readonly root: string;
	readonly settings: Settings;
	/** Every plugin of the plugin source, by name; a session loads the plugins of its set. */
	readonly plugins: ReadonlyMap<string, Plugin>;
	/** Runs everything again instead of reading the cache. */
	readonly force: boolean;
	readonly sandbox: Sandbox;
	readonly store: Store;
	readonly scheduler: Scheduler;
	/** The working directory of each session key, which its runs take turns in. */
	readonly workspaces: Workspaces;
	readonly signal: AbortSignal;
	readonly digests: SharedDigests;
	readonly templates: Memo<Server, Promise<Uint8Array>>;
	/** `tools/list` of the fake server, which converts every schema to JSON Schema. */
	readonly listings: Memo<Server, ToolListing>;
	/** `+world.ts` and `+workspace/`, by the directory of the case or the conversation. */
	readonly startDigests: Memo<string, Promise<string>>;
	readonly graderDigests: Memo<Case, Promise<string>>;
	/** Several cases can continue one turn, which still records once per arm. */
	readonly recordings: Memo<TurnJob<Turn>, Promise<Recording>>;
}
