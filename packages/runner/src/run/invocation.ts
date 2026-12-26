import type { Memo } from '@ascendo/adapter/memo';
import type { Runtime } from '@ascendo/core';
import type { Scheduling } from '@ascendo/core/harness';

import type { Sandbox } from './agent/index.ts';
import type { Condition } from './condition.ts';
import type { DatabaseTemplate } from './database.ts';
import type { FinalWorkspaces } from './finals/index.ts';
import type { CodeDigests, JudgeDigests } from './grade/index.ts';
import type { MachineNames } from './leak.ts';
import type { PathTrie } from './mention/index.ts';
import type { ExcerptIndex } from './observe/index.ts';
import type { Machine, PathMap } from './paths/index.ts';
import type { ScopedCopy } from './plugin/index.ts';
import type { Scheduler } from './schedule.ts';
import type { Server, ToolListing } from './servers/index.ts';
import type { AgentSettings, Settings } from './settings.ts';
import type { HarnessVersions } from './stale.ts';
import type { StartCopy, StartOrigin } from './starts.ts';
import type { Store } from './store.ts';

/** A copy of a plugin with its plugin scope for the harness. Observation finds its files through the trie and their excerpts through the index. */
export interface ObservedCopy extends ScopedCopy {
	readonly trie: PathTrie;
	readonly index: ExcerptIndex;
}

/** The Chain Key uses the common digest. The Pin uses the full digest. Each Session checks the handlers it ran. */
export interface DigestedServer {
	readonly server: Server;
	readonly digest: string;
	readonly full: string;
	/** The files outside its directory that `full` covers through an import. */
	readonly external: readonly string[];
	readonly handlers: ReadonlyMap<string, string>;
}

export interface Invocation {
	/** The project directory, which holds `.ascendo/`. */
	readonly root: string;
	/** The directories of the user. The evidence of the Store names neither. */
	readonly machine: Pick<Machine, 'host' | 'project'>;
	/** Puts them back into what the Store keeps of a session. */
	readonly restore: PathMap;
	/** A Judge can use a different Harness from the agent. */
	readonly restoreScore: PathMap;
	/** The names of this machine and its user, which placeholders replace like its directories. */
	readonly names: MachineNames;
	/** The temporary directory of the invocation, which holds the plugin copy and every home. */
	readonly directory: string;
	readonly settings: Settings;
	readonly agentSettings: AgentSettings;
	/** The Runtime of the harness of the agent sessions, which its graders read. */
	readonly runtime: Runtime;
	/** Every plugin of the plugin source with the scope of this harness by name. A session loads the plugins of its set. */
	readonly plugins: ReadonlyMap<string, ObservedCopy>;
	/** The current digest of each Excerpt, whole Plugin, and Tool handler. */
	readonly digests: ReadonlyMap<string, string>;
	/** Every fake server of the suite and its digest by server ID. */
	readonly servers: ReadonlyMap<string, DigestedServer>;
	/** The conditions whose selected chains replace their stored sessions. */
	readonly refreshConditions: readonly Condition[];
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
	/** Puts together what the store keeps in parts. */
	readonly finals: FinalWorkspaces;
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
	readonly voteOrder: Scheduling['votes'];
}
