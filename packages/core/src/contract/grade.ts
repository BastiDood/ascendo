import type { Promisable } from 'type-fest';
import { z } from 'zod';

import type { GraderEnforcement } from './enforcement.ts';
import type { SuiteRuntime } from './runtimes.ts';
import type { Database, ServerName } from './servers.ts';
import type { Trace } from './trace.ts';

export type { FailureRate, PassRate, ResolutionRate } from './enforcement.ts';
export type { GraderEnforcement };

/** Whether a trigger is a skill, an agent, or a file. */
export type TriggerKind = 'skill' | 'agent' | 'file';

/** A skill, an agent, or a file of a plugin under test, which `triggers` in `+prompt.md` lists under `skills`, `agents`, or `files`. */
export interface Trigger {
	readonly plugin: string;
	readonly kind: TriggerKind;
	/** The path of a file below the root of its plugin or the pattern that `triggers` gives. */
	readonly name: string;
}

export interface WorkspaceChange {
	readonly path: string;
	readonly status: 'created' | 'modified' | 'deleted';
}

/** A read-only view of the regular files at one Session boundary. */
export interface WorkspaceView {
	readonly exists: (path: string) => Promise<boolean>;
	/** Missing files give `undefined`. Invalid UTF-8 or a NUL byte gives `null`. I/O errors reject. */
	readonly readText: (path: string) => Promise<string | null | undefined>;
}

export interface Workspace {
	readonly initial: WorkspaceView;
	readonly start: WorkspaceView;
	readonly end: WorkspaceView;
	/** The copy of the final workspace in the results directory. */
	readonly root: string;
	/** Paths whose content hash differs between the start and the end of the run. */
	readonly changes: readonly WorkspaceChange[];
}

export type EvidenceSource = Readonly<z.infer<typeof EvidenceSource>>;
/** Evidence that a Code Grader can request from the Runner. */
export const EvidenceSource = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('database'), server: z.string().min(1) }),
	z.object({
		kind: z.enum([
			'trace',
			'runtime',
			'workspace',
			'initial',
			'start',
			'end',
			'changes',
			'databases',
		]),
	}),
]);

export interface GradeContext<Handle = Database> {
	/** The Runtime of the harness that ran the session, such as `claude` for Claude Code. */
	readonly runtime: SuiteRuntime;
	readonly trace: Trace;
	readonly workspace: Workspace;
	/** Final database handles for the Fake Servers. */
	readonly db: ReadonlyMap<ServerName, Handle>;
	/** Loads the sources of one check before it reads them. Omit when all Evidence is available. */
	readonly load?: (sources: readonly EvidenceSource[]) => Promise<void> | undefined;
}

/** The result stored for a Code Grader. */
export type Score = RecordedAssertion | RecordedMetric;

interface RecordedAssertion extends AssertionResult {
	readonly kind: 'assertion';
}

interface RecordedMetric extends MetricResult {
	readonly kind: 'metric';
}

export interface GraderSettings {
	/** Zero the Run Score when this Grader scores below 1 in either Condition. */
	readonly zeroOnFailure?: boolean;
	/**
	 * Send later messages only after this Grader earns full credit. A confirmed miss blocks
	 * dependent Runs. Without a confirmed miss an Unavailable prerequisite leaves them unscored.
	 * The setting does not affect the Run of the graded Case.
	 */
	readonly blockOnFailure?: boolean;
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
	readonly check: Assertion | Metric;
}

export interface AssertionResult {
	readonly value: boolean | null;
	readonly rationale: string;
}

export interface MetricResult {
	readonly value: number | null;
	readonly rationale: string;
}

interface EvidenceRequirements {
	/** Discovery inspects this list. The evaluator must load each source before reading it.
	 * Use `assertion` or `metric` to package the evaluator with that loading step. */
	readonly sources: readonly EvidenceSource[];
}

export interface Assertion extends EvidenceRequirements {
	readonly kind: 'assertion';
	readonly evaluate: (context: GradeContext) => Promisable<AssertionResult>;
}

export interface Metric extends EvidenceRequirements {
	readonly kind: 'metric';
	readonly evaluate: (context: GradeContext) => Promisable<MetricResult>;
}
