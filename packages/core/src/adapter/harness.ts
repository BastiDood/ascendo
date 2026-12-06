import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonObject } from 'type-fest';

import type { Message, SkillRun } from '#contract/grade.ts';
import type { Spell } from '#run/history/index.ts';
import type { LoadedPlugin } from '#run/plugin/index.ts';
import type { HarnessDescription, Totals } from '#run/session.ts';
import type { RateLimit } from '#run/stop.ts';

import type { ToolServer } from './tools.ts';

/** What every session of one invocation shares. */
export interface HarnessHost {
	/** The environment of the host, from which the harness takes its credentials and nothing else. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (limit: RateLimit) => void;
}

/** What every session of a harness takes. */
interface SessionRun {
	/**
	 * `HOME` of the session: a directory that only this session uses, which the caller empties and
	 * deletes. The harness keeps its state below it, as it does in the home of a user.
	 */
	readonly home: string;
	/** The working directory, below `home`, which the caller prepares. */
	readonly cwd: string;
	/** The raw log, which the harness writes as the session runs, so that a crash still leaves it. */
	readonly raw: string;
	readonly signal: AbortSignal;
	/**
	 * Receives what the session reported in total as soon as it reports it, so that its cost counts
	 * even when the harness fails after the session ends.
	 */
	readonly onTotals: (totals: Totals) => void;
}

export interface AgentRun extends SessionRun {
	readonly prompt: string;
	/** The overrides that the case or the turn gives this harness, which `Harness.overrides` checked. */
	readonly overrides: JsonObject;
	/** The plugins under test, each at its read-only copy; none in the baseline condition. */
	readonly plugins: readonly LoadedPlugin[];
	readonly servers: readonly ToolServer[];
	/**
	 * The `recording` of the turn that this session continues. The harness restores it below `home`
	 * and continues a copy, so that the recording stays the same for every session that continues it.
	 */
	readonly continues?: string;
	/** A recorded turn keeps its session, which the outcome returns as `recording`. */
	readonly record: boolean;
}

export interface AgentOutcome {
	/** The main thread, starting with the prompt. */
	readonly messages: readonly Message[];
	/**
	 * Each skill and each agent that the session ran, once per run, on any thread, subagents included.
	 * Core reads the skills and the triggers of the run from it.
	 */
	readonly invoked: readonly Invoked[];
	readonly session: HarnessDescription;
	/** What the session reported in total, including what a resumed recording carried; absent without a result. */
	readonly totals?: Totals;
	/** The session of a recorded turn, without the locations of this machine; absent when it never started. */
	readonly recording?: string;
}

/** A skill or an agent that a session ran. One that belongs to no plugin has no `plugin`. */
export interface Invoked extends SkillRun {
	readonly kind: 'skill' | 'agent';
}

export interface JudgeRun extends SessionRun {
	readonly prompt: string;
	/** The system prompt of the judge. */
	readonly instructions: string;
	/** The verdict that the session must return. */
	readonly output: StandardJSONSchemaV1;
	/** The overrides that the judge gives this harness, which `Harness.overrides` checked. */
	readonly overrides: JsonObject;
}

export interface JudgeOutput {
	readonly type: 'output';
	/** What the model returned, which the caller validates. */
	readonly value: unknown;
}

export interface JudgeFailure {
	readonly type: 'failure';
	readonly reason: string;
}

export interface JudgeOutcome {
	readonly session: HarnessDescription;
	readonly totals?: Totals;
	readonly result: JudgeOutput | JudgeFailure;
}

export interface HarnessSessions {
	readonly agent: (run: AgentRun) => Promise<AgentOutcome>;
	readonly judge: (run: JudgeRun) => Promise<JudgeOutcome>;
	/**
	 * The secret of the host that the sessions authenticate with. A session can print it, so core
	 * redacts everything that it stores of a session, and the harness redacts its raw log.
	 */
	readonly credential: string;
	/**
	 * The other spellings in which the harness writes a path, so that `scrub` finds the path in each
	 * one. Every path gets the same kinds on every system, so that a recording restores anywhere.
	 */
	readonly spell: Spell;
}

/** Runs the sessions with its own settings, such as `claude({ model })` from `@ascendo/adapter-claude`, with the tool servers in this process. */
export interface Harness {
	/** Names the directories of the harness below `.ascendo/` and below the directory of the invocation, such as `claude`. */
	readonly id: string;
	/** The version that pins what the harness does. A reused session of another version is stale. */
	readonly version: () => Promise<string>;
	/** The settings that every session of the harness starts from, as JSON, which the keys, the reports, and the pins hold. */
	readonly settings: JsonObject;
	/** Checks the section of this harness in the front matter of a case, a turn, or a judge, and gives its overrides. */
	readonly overrides: StandardSchemaV1<unknown, JsonObject>;
	/** The harness whose sessions vote for the judges; absent when the harness judges its own runs. */
	readonly judge?: Harness;
	/** Throws when the host lacks the credentials of the harness. */
	readonly start: (host: HarnessHost) => HarnessSessions;
}
