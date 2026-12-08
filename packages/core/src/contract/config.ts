import type { DatabaseAdapter } from '#adapter/database.ts';
import type { Harness } from '#adapter/harness.ts';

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
	/**
	 * The most runs of each case in each condition that `full` plans for a role. A first wave of 3 runs
	 * sizes a second wave, so that the verdict detects an effect of 10 points with 80% power, up to this
	 * limit. At least 3, the first wave; defaults to 10.
	 */
	readonly maxRuns?: number;
	/** The names of the plugins that every case loads together, unless a case or a turn names its own. Defaults to every plugin of the plugin source. */
	readonly plugins?: readonly string[];
}
