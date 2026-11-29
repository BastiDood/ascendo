import type { StandardJSONSchemaV1 } from '@standard-schema/spec';

import type { RunSettings, SessionSettings } from '#contract/config.ts';
import type { Message } from '#contract/grade.ts';
import type { PluginRoot, Spell } from '#run/history/index.ts';
import type { HarnessDescription, Totals } from '#run/session.ts';
import type { RateLimit } from '#run/stop.ts';

import type { HostedServer } from './mcp.ts';
import type { ToolServer } from './tools.ts';

/** What every session of one invocation shares. */
export interface HarnessHost {
	/** The environment of the host, from which the harness takes its credentials and nothing else. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** `CLAUDE_CONFIG_DIR` and the like: a temporary directory for the state of the harness, which every session shares. */
	readonly config: string;
	/** A temporary directory next to `config` for the home of every session, so that `~` never reaches the profile of the user. */
	readonly home: string;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (limit: RateLimit) => void;
}

/** What every session of a harness takes. */
interface SessionRun {
	/** The raw log, which the harness writes as the session runs, so that a crash still leaves it. */
	readonly raw: string;
	readonly signal: AbortSignal;
	/**
	 * Receives what the session reported in total as soon as it reports it, so that its cost counts
	 * even when the harness fails after the session ends.
	 */
	readonly onTotals: (totals: Totals) => void;
}

export interface AgentRun<Server> extends SessionRun {
	/** Unique to the session, so that the files of two sessions never collide. */
	readonly id: string;
	readonly prompt: string;
	readonly settings: SessionSettings;
	/** The working directory, which the caller prepares and deletes. */
	readonly cwd: string;
	/** The plugins under test; none in the baseline arm. */
	readonly plugins: readonly PluginRoot[];
	readonly servers: readonly Server[];
	/** What `resume` returned for the recorded turn that this session continues. */
	readonly resume?: string;
	/** A recorded turn keeps its session, which the outcome returns as `recording`. */
	readonly record: boolean;
}

export interface AgentOutcome {
	/** The main thread, starting with the prompt. */
	readonly messages: readonly Message[];
	/** Each skill that the session ran, once per run, subagents included. */
	readonly skills: readonly string[];
	/** The skills and agents of the plugins under test that fired, as `<plugin>:<name>`. */
	readonly triggers: readonly string[];
	readonly session: HarnessDescription;
	/** What the session reported in total, including what a resumed recording carried; absent without a result. */
	readonly totals?: Totals;
	/** The session of a recorded turn, without the locations of this machine; absent when it never started. */
	readonly recording?: string;
}

export interface JudgeRun extends SessionRun {
	readonly prompt: string;
	/** The system prompt of the judge. */
	readonly instructions: string;
	/** The verdict that the session must return. */
	readonly output: StandardJSONSchemaV1;
	readonly settings: RunSettings;
	/** A copy of the evidence, which the session can only read. */
	readonly cwd: string;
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

export interface ResumeTarget {
	/** The `id` of the session that continues the recording. */
	readonly id: string;
	readonly cwd: string;
	readonly plugins: readonly PluginRoot[];
}

export interface HarnessSessions<Server> {
	readonly agent: (run: AgentRun<Server>) => Promise<AgentOutcome>;
	readonly judge: (run: JudgeRun) => Promise<JudgeOutcome>;
	/** Restores a recording for the session `target.id`, and returns its `AgentRun.resume`. */
	readonly resume: (recording: string, target: ResumeTarget) => Promise<string>;
	/**
	 * The other spellings in which the harness writes a path, so that `scrub` finds the path in each
	 * one. Every path gets the same kinds on every system, so that a recording restores anywhere.
	 */
	readonly spell: Spell;
}

interface HarnessBase {
	/** The version that pins what the harness does, which every session key covers. */
	readonly version: () => Promise<string>;
}

/** A harness that runs the tool servers in this process, such as `CLAUDE` from `@ascendo/claude`. */
export interface ProcessHarness extends HarnessBase {
	readonly reach: 'process';
	/** Throws when the host lacks the credentials of the harness. */
	readonly start: (host: HarnessHost) => HarnessSessions<ToolServer>;
}

/** A harness that runs in another process, which reaches the tool servers that an `McpHost` serves. */
export interface EndpointHarness extends HarnessBase {
	readonly reach: 'endpoint';
	/** Throws when the host lacks the credentials of the harness. */
	readonly start: (host: HarnessHost) => HarnessSessions<HostedServer>;
}

export type Harness = ProcessHarness | EndpointHarness;
