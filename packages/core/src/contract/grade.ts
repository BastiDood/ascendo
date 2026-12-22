import type { SuiteRuntime } from './runtimes.ts';
import type { Database, Servers } from './servers.ts';
import type { Trace } from './trace.ts';

/** Whether a trigger is a skill or an agent. A command is a skill. */
export type TriggerKind = 'skill' | 'agent';

/** A skill or an agent of a plugin under test, which `triggers` in `+prompt.md` lists under `skills` or `agents`. */
export interface Trigger {
	readonly plugin: string;
	readonly kind: TriggerKind;
	readonly name: string;
}

export interface WorkspaceChange {
	readonly path: string;
	readonly status: 'created' | 'modified' | 'deleted';
}

export interface Workspace {
	/** The copy of the final workspace in the results directory. */
	readonly root: string;
	/** Paths whose content hash differs between the start and the end of the run. */
	readonly changes: readonly WorkspaceChange[];
}

export interface GradeContext {
	/** The Runtime of the harness that ran the session, such as `claude` for Claude Code. */
	readonly runtime: SuiteRuntime;
	readonly trace: Trace;
	readonly workspace: Workspace;
	/** Final state of each server's database. */
	readonly db: { readonly [S in keyof Servers]: Database };
}

export interface Score {
	/** From 0 to 1. */
	readonly score: number;
	readonly rationale?: string;
}

/** Exact upper bound on the share of Plugin Runs that can fail a Grader. */
export interface FailureRate {
	readonly failures: number;
	readonly per: number;
}

/** Exact pass-rate change or drop expressed as a fraction. */
export interface PassRate {
	readonly passes: number;
	readonly per: number;
}

/** Each limit inherits independently. Null clears that limit. */
export interface GraderEnforcement {
	/** The largest allowed share of Plugin Runs with a Grader score below 1. */
	readonly maxFailureRate?: FailureRate | null;
	readonly baseline?: {
		/** The smallest allowed Plugin pass rate minus Baseline pass rate. */
		readonly minPassRateChange?: PassRate | null;
	};
	readonly pin?: {
		/** The largest allowed drop in Plugin pass rate from the Pin. */
		readonly maxPassRateDrop?: PassRate | null;
		/** The largest allowed drop in the Plugin minus Baseline pass-rate change from the Pin. */
		readonly maxEffectDrop?: PassRate | null;
	};
}

export interface GraderSettings {
	/** Zero the Run Score when this Grader scores below 1 in either Condition. */
	readonly zeroOnFailure?: boolean;
	readonly enforcement?: GraderEnforcement;
}

/** The default export of a `+graders/*.ts` file. The file name is its ID. */
export interface Grader extends GraderSettings {
	/** Relative weight in the run score. Defaults to 1. */
	readonly weight?: number;
	/**
	 * Keeps the score of a session while the grader, its imports, and the other files of `+graders/`
	 * that are no grader stay the same. Defaults to true. Set it to false when the score depends on
	 * anything else, such as the time, the network, or a file that the grader reads by its path. Such
	 * a grader needs the evidence of the session on every run.
	 */
	readonly cache?: boolean;
	/** Receives only the Run context. The Grader settings apply after the check. */
	readonly check: (this: undefined, ctx: GradeContext) => Score | Promise<Score>;
}
