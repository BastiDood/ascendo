import type { JsonValue } from 'type-fest';

import type { Database, Servers } from './servers.ts';
import type { RecordedCall } from './tool.ts';
import type { Trace, NativeEvidence } from './trace.ts';

/** A tool that the agent used under its harness name, including built-ins such as `Skill` and `Write`. */
export interface ToolUse {
	readonly id: string;
	readonly name: string;
	readonly input: JsonValue;
}

export interface TextPart {
	readonly type: 'text';
	readonly text: string;
}

export interface ThinkingPart {
	readonly type: 'thinking';
	readonly text: string;
}

export interface ToolUsePart extends ToolUse {
	readonly type: 'tool_use';
	/** The Harness reported the completed operation without a separate request in the SDK stream. */
	readonly observedAt?: 'completion';
}

export interface ToolResultPart {
	readonly type: 'tool_result';
	readonly toolUseId: string;
	readonly result:
		| { readonly type: 'success' | 'error'; readonly text?: string }
		| { readonly type: 'structured'; readonly value: JsonValue };
}

export type TranscriptPart = TextPart | ThinkingPart | ToolUsePart | ToolResultPart;

export interface Message {
	/** The Harness marked this message as an error. */
	readonly error?: string;
	readonly phase?: 'commentary' | 'partial_answer' | 'final_answer';
	readonly role: 'user' | 'assistant';
	readonly parts: readonly TranscriptPart[];
}

export type ServerCalls<S extends keyof Servers> = {
	readonly [T in keyof Servers[S]['tools']]: readonly RecordedCall<Servers[S]['tools'][T]>[];
};

/**
 * One run of a skill. A skill of a plugin under test has its `plugin` and its name within the
 * plugin. Any other skill has no `plugin` and the name as the harness wrote it.
 */
export interface SkillRun {
	readonly threadId?: string;
	readonly plugin?: string;
	readonly name: string;
}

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
	readonly runtime: NativeEvidence['runtime'];
	readonly trace: Trace;
	readonly native: NativeEvidence;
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
	 * Reuses the score of a reused session while the grader, its imports, and the other files of
	 * `+graders/` that are no grader stay the same. Set it only when the score depends on nothing else.
	 * Defaults to false, so that the grader always runs.
	 */
	readonly cache?: boolean;
	/** Receives only the Run context. The Grader settings apply after the check. */
	readonly check: (this: undefined, ctx: GradeContext) => Score | Promise<Score>;
}
