import { z } from 'zod';

import type { DatabaseProvider } from '#database.ts';
import type { HarnessConfig } from '#harness/index.ts';

import type { GraderSettings } from './grade.ts';

export type AdapterSettings = z.infer<typeof AdapterSettings>;
export const AdapterSettings = z.record(z.string(), z.json());

/**
 * Each program of a plugin with the files that running it can read. A program is a script, a file in
 * `bin/`, or a file that holds code itself such as `hooks/hooks.json`. Its key is its exact path from the
 * plugin root. The files are patterns in the syntax of `.gitignore` relative to the plugin root.
 */
export type PluginReads = Readonly<Record<string, readonly string[]>>;

/** The default export of `evals/+config.ts`. */
export interface Config {
	/**
	 * Runs the sessions with its own settings, such as `claude()` from `@ascendo/adapter-claude`.
	 * Several harnesses run the suite side by side on one scheduler, each with its own reports.
	 */
	readonly harness: readonly HarnessConfig[];
	/** The schema layer of the fake servers. Without one, `db` is a `DatabaseSync` and `+schema.ts` is an error. */
	readonly database?: DatabaseProvider;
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
	 * The files that the programs of each plugin can read, by plugin name. A session that names a
	 * program observes these files instead of every loaded plugin. Every hook and every file in `bin/`
	 * of a listed plugin needs an entry. Ascendo cannot check a declaration. A program that reads more
	 * than its entry says makes a reuse stale. Every reuse that trusts a declaration shows in the report.
	 */
	readonly dangerouslyDeclaredReads?: Readonly<Record<string, PluginReads>>;
}

/** The default export of a Group's `+config.ts`. Omitted settings inherit from its parent. */
export type GroupConfig = Pick<Config, 'grader' | 'judge'>;
