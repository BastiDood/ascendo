import type { DatabaseAdapter } from '#adapter/database.ts';
import type { Harness } from '#adapter/harness.ts';

import type { FailureSettings } from './grade.ts';

/** One entry of `dangerouslyDeclaredReads`: the scripts that it selects and the files that running them can read. */
export interface ReadsEntry {
	/** Patterns in the syntax of `.gitignore` relative to the plugin root. */
	readonly files: readonly string[];
	/** Patterns in the syntax of `.gitignore` relative to the plugin root. */
	readonly reads: readonly string[];
}

/** The default export of `evals/+config.ts`. Both failure settings default to false. */
export interface Config extends Partial<FailureSettings> {
	/**
	 * Runs the sessions with its own settings, such as `claude({ model })` from `@ascendo/adapter-claude`.
	 * Several harnesses run the suite side by side on one scheduler, each with its own reports.
	 */
	readonly harness: Harness | readonly Harness[];
	/** The schema layer of the fake servers. Without one, `db` is a `DatabaseSync` and `+schema.ts` is an error. */
	readonly database?: DatabaseAdapter;
	/** The most sessions that run at the same time: agent sessions, judge votes, and turn recordings together. Defaults to 1. */
	readonly concurrency?: number;
	/**
	 * The most runs of each case in each condition that `full` plans for a role. A first wave of 3 runs
	 * sizes a second wave, so that the verdict detects an effect of 10 points with 80% power, up to this
	 * limit. The First Wave sets the minimum of 3. Defaults to 5.
	 */
	readonly maxRuns?: number;
	/** Votes per Judge unless the Case or the Judge sets `votes`. Defaults to 3. */
	readonly votes?: number;
	/** Fake Servers for root Cases and root Turns unless they select their own. Defaults to all. */
	readonly servers?: readonly string[];
	/** The names of the plugins that every case loads together, unless a case or a turn names its own. Defaults to every plugin of the plugin source. */
	readonly plugins?: readonly string[];
	/**
	 * The files that the scripts of each plugin can read, by plugin name. A session that names a
	 * selected script observes the files that its entry reads instead of every loaded plugin. Ascendo
	 * cannot check a declaration. A script that reads more than its entry says makes a reuse stale.
	 * Every reuse that trusts a declaration shows in the report.
	 */
	readonly dangerouslyDeclaredReads?: Readonly<Record<string, readonly ReadsEntry[]>>;
}
