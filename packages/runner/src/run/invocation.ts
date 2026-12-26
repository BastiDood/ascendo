import type { Machine, PathMap } from '@ascendo/adapter/locations';
import type { Memo } from '@ascendo/adapter/memo';
import type { Runtime } from '@ascendo/core';
import type { Scheduling } from '@ascendo/core/harness';
import type { Condition } from '@ascendo/reporter';

import type { DatabaseTemplate } from '#database/index.ts';
import type { CodeDigests, JudgeDigests } from '#grading/index.ts';
import type { PathTrie } from '#mentions/index.ts';
import type { ScopedCopy } from '#plugins/index.ts';
import type { Server } from '#servers/index.ts';
import type { Store } from '#store/index.ts';
import type { AgentSettings, Settings } from '#suite/settings.ts';
import type { StartCopy, StartOrigin } from '#suite/starts.ts';
import type { HarnessVersions } from '#versions/index.ts';

import type { FinalWorkspaces } from './conversation/grade/workspaces/index.ts';
import type { ExcerptIndex } from './conversation/send/capture/observe/index.ts';
import type { Sandbox } from './conversation/send/launch/agent.ts';
import type { MachineNames } from './privacy.ts';
import type { Scheduler } from './schedule.ts';

/** A copy of a plugin with its plugin scope for the harness. Observation finds its files through the trie and their excerpts through the index. */
export interface ObservedCopy extends ScopedCopy {
	readonly trie: PathTrie;
	readonly index: ExcerptIndex;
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
	/** The conditions whose selected chains replace their stored sessions. */
	readonly refreshConditions: readonly Condition[];
	readonly sandbox: Sandbox;
	readonly store: Store;
	readonly scheduler: Scheduler;
	/** Bound live SQLite images without holding a Session slot while Votes queue. */
	readonly databaseGrades: Scheduler;
	readonly runs: Scheduling['runs'];
	/** The directory of the homes of the agent Sessions. */
	readonly agents: string;
	/** The directory of the homes of the judges of each attempt. */
	readonly judges: string;
	/** Puts together what the store keeps in parts. */
	readonly finals: FinalWorkspaces;
	readonly signal: AbortSignal;
	/** No key covers them, so that an upgrade reuses the store and marks what it reuses as stale. */
	readonly versions: HarnessVersions;
	readonly templates: Memo<Server, Promise<DatabaseTemplate>>;
	/** The copy of the start of each root Case that a selected Case starts from. */
	readonly starts: ReadonlyMap<StartOrigin, StartCopy>;
	/** All Harnesses share the same Code Grader sources and trace. */
	readonly codeDigests: CodeDigests;
	/** Only the active judge Harness contributes its settings and overrides. */
	readonly judgeDigests: JudgeDigests;
	readonly voteOrder: Scheduling['votes'];
}
