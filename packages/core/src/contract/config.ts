import type { DatabaseAdapter } from '#database.ts';
import type { Harness } from '#harness/index.ts';

import type { GraderSettings } from './grade.ts';

/** The command of a hook as its plugin writes it: one string, or `command` followed by its `args`. */
export type HookCommand = string | readonly [command: string, ...args: string[]];

/** One entry of `dangerouslyDeclaredReads`: the scripts that it selects and the files that running them can read. */
export interface ReadsEntry {
	/** Patterns in the syntax of `.gitignore` relative to the plugin root. */
	readonly files: readonly string[];
	/** Patterns in the syntax of `.gitignore` relative to the plugin root. */
	readonly reads: readonly string[];
}

/** The default export of `evals/+config.ts`. */
export interface Config {
	/**
	 * Runs the sessions with its own settings, such as `claude({ model })` from `@ascendo/adapter-claude`.
	 * Several harnesses run the suite side by side on one scheduler, each with its own reports.
	 */
	readonly harness: Harness | readonly Harness[];
	/** The schema layer of the fake servers. Without one, `db` is a `DatabaseSync` and `+schema.ts` is an error. */
	readonly database?: DatabaseAdapter;
	/** The most sessions that run at the same time: agent sessions, judge votes, and turn recordings together. Defaults to 1. */
	readonly concurrency?: number;
	/** Validate all selected Recordings before running Cases. A failure stops every Harness. Defaults to false. */
	readonly stopOnRecordingFailure?: boolean;
	/**
	 * The most runs of each case in each condition that `full` plans for a role. A first wave of 3 runs
	 * sizes a second wave, so that the verdict detects an effect of 10 points with 80% power, up to this
	 * limit. The First Wave sets the minimum of 3. Defaults to 5.
	 */
	readonly maxRuns?: number;
	/** Defaults for root Cases and root Turns. Each selection defaults to all. */
	readonly session?: {
		/** Fake Server IDs. An empty list selects none. */
		readonly servers?: readonly string[];
		/** Names of Plugins from the Plugin Source. */
		readonly plugins?: readonly string[];
	};
	/** Defaults for all Graders. No enforcement is enabled by default. */
	readonly grader?: GraderSettings;
	readonly judge?: {
		/** Votes per Judge unless a Group, Case, or Judge overrides the count. Defaults to 1. */
		readonly votes?: number;
	};
	/**
	 * The files that the scripts of each plugin can read, by plugin name. A session that names a
	 * selected script observes the files that its entry reads instead of every loaded plugin. Ascendo
	 * cannot check a declaration. A script that reads more than its entry says makes a reuse stale.
	 * Every reuse that trusts a declaration shows in the report.
	 */
	readonly dangerouslyDeclaredReads?: Readonly<Record<string, readonly ReadsEntry[]>>;
}

/** The default export of a Group's `+config.ts`. Omitted settings inherit from its parent. */
export type GroupConfig = Pick<Config, 'grader' | 'judge'>;
