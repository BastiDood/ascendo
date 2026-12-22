import type { Memo } from '@ascendo/adapter/memo';
import type { Runtime } from '@ascendo/core';
import type { Scheduling } from '@ascendo/core/harness';

import type { Sandbox } from './agent/index.ts';
import type { Condition } from './condition.ts';
import type { DatabaseTemplate } from './database.ts';
import type { Case, Turn } from './discover/index.ts';
import type { CodeDigests, JudgeDigests } from './grade/index.ts';
/** A copy of a plugin with its plugin scope for the harness. Observation finds its files through the trie and their excerpts through the index. */
import type { Machine, PathMap } from './history/index.ts';
import type { ExcerptIndex } from './observe/index.ts';
import type { PathTrie } from './observe/mention.ts';
import type { Chain, TurnJob } from './plan/index.ts';
import type { ScopedCopy } from './plugin/index.ts';
import type { RecordingResult } from './recording/index.ts';
import type { Scheduler } from './schedule.ts';
import type { Server, ToolListing } from './servers/index.ts';
import type { Settings } from './settings.ts';
import type { HarnessVersions } from './stale.ts';
import type { StartCopy, StartOrigin } from './starts.ts';
import type { ChainGeneration, Store } from './store.ts';

export interface ObservedCopy extends ScopedCopy {
	readonly trie: PathTrie;
	readonly index: ExcerptIndex;
}

/** The Chain Key uses the common digest. The Pin uses the full digest. Each Session checks the handlers it ran. */
export interface DigestedServer {
	readonly server: Server;
	readonly digest: string;
	readonly full: string;
	readonly handlers: ReadonlyMap<string, string>;
}

export interface Invocation {
	/** The project directory, which holds `.ascendo/`. */
	readonly root: string;
	/** The directories of the user. The evidence of the Store names neither. */
	readonly machine: Pick<Machine, 'host' | 'project'>;
	/** Puts them back into what the Store keeps of a session. */
	readonly restore: PathMap;
	/** The temporary directory of the invocation, which holds the plugin copy and every home. */
	readonly directory: string;
	readonly settings: Settings;
	/** The Runtime of the harness of the agent sessions, which its graders read. */
	readonly runtime: Runtime;
	/** Every plugin of the plugin source with the scope of this harness by name. A session loads the plugins of its set. */
	readonly plugins: ReadonlyMap<string, ObservedCopy>;
	/** The current digest of each Excerpt, whole Plugin, and Tool handler. */
	readonly digests: ReadonlyMap<string, string>;
	/** Every fake server of the suite and its digest by server ID. */
	readonly servers: ReadonlyMap<string, DigestedServer>;
	/** The conditions whose selected chains replace their stored generations. */
	readonly refreshConditions: ReadonlySet<Condition>;
	readonly sandbox: Sandbox;
	readonly store: Store;
	readonly scheduler: Scheduler;
	/** Bound live SQLite images without holding a Session slot while Votes queue. */
	readonly databaseGrades: Scheduler;
	readonly runs: Scheduling['runs'];
	/** The directory of agent and Recording homes. */
	readonly agents: string;
	/** The directory of the homes of the judges of each attempt. */
	readonly judges: string;
	/** The directory of the copy of each recording that later turns and cases resume. */
	readonly recordingCopies: string;
	readonly signal: AbortSignal;
	/** No key covers them, so that an upgrade reuses the store and marks what it reuses as stale. */
	readonly versions: HarnessVersions;
	readonly templates: Memo<Server, Promise<DatabaseTemplate>>;
	/** The ordered Tool definitions advertised by each Fake Server. */
	readonly listings: Memo<Server, ToolListing>;
	/** The copy of the start of each selected case, or of the conversation that the case continues. */
	readonly starts: ReadonlyMap<StartOrigin, StartCopy>;
	/** All Harnesses share the same Code Grader sources and trace. */
	readonly codeDigests: CodeDigests;
	/** Only the active judge Harness contributes its settings and overrides. */
	readonly judgeDigests: JudgeDigests;
	/** The same planned Chain identifies its Generation across Waves. */
	readonly generations: Map<Chain<Case>, ChainGeneration>;
	/** Several cases can continue one turn, which still records once per condition. */
	readonly voteOrder: Scheduling['votes'];
	readonly recordings: Memo<TurnJob<Turn>, Promise<RecordingResult>>;
}
