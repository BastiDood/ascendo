import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonObject, UnknownRecord } from 'type-fest';

import type { TriggerKind } from '#contract/grade.ts';
import type { Runtime } from '#contract/runtimes.ts';
import type { Activity, Message, SkillRun, ServerTool, TraceEvent } from '#contract/trace.ts';

import type { HarnessDescription, Totals } from './session.ts';
import type { ToolServer } from './tools.ts';

/** What every session of one invocation shares. */
export interface HarnessHost {
	/** The environment of the host. The harness takes its credentials from it and nothing else. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (limit: RateLimit) => void;
}

/** What every session of a harness takes. */
interface SessionRun {
	/**
	 * `HOME` of the Session. Votes of one Attempt share it.
	 */
	readonly home: string;
	/** A private temporary directory for this Session. The caller removes it. */
	readonly temp: string;
	/** The working directory, below `home`, which the caller prepares. */
	readonly cwd: string;
	/**
	 * A directory outside `home` that Votes of one Attempt share. A
	 * harness that keeps state outside the home keeps it here, such as `CODEX_HOME` of `codex()`.
	 */
	readonly state: string;
	/** The raw log, which the harness writes as the session runs, so that a crash still leaves it. */
	readonly raw: string;
	readonly signal: AbortSignal;
	/**
	 * Receives what the session reported in total as soon as it reports it, so that its cost counts
	 * even when the harness fails after the session ends. A session that reports again passes its
	 * running total, which holds what it reported before.
	 */
	readonly onTotals: (totals: Totals) => void;
}

export interface AgentRun extends SessionRun {
	readonly prompt: string;
	/** The overrides that the case or the turn gives this harness, which `Harness.overrides` checked. */
	readonly overrides: JsonObject;
	/** The plugins under test, each at its read-only copy; none in the baseline condition. */
	readonly plugins: readonly AgentPlugin[];
	readonly servers: readonly ToolServer[];
	/** The recorded turn that this session continues. */
	readonly continues?: ContinuedHistory;
	/** A recorded turn keeps its history, which the outcome returns as `recording`. */
	readonly record: boolean;
}

/**
 * The history of a recorded turn as the harness wrote it. The model keeps its reasoning and the
 * provider keeps its prompt cache only while every byte and the ID stay the same.
 */
export interface ResumableHistory {
	readonly id: string;
	/** The JSONL file. */
	readonly file: string;
}

/** The harness continues a copy below `home`, so that the history stays the same for every session. */
export interface ContinuedHistory extends ResumableHistory {
	/** The directories of each session that recorded a part of the history, the latest first. */
	readonly places: readonly RecordedPlace[];
}

/** A history keeps naming files in the directories of the session that recorded it. Both are gone. */
export interface RecordedPlace extends Pick<SessionRun, 'cwd'> {
	readonly state: string;
}

/** A loaded plugin, which a stored session names by its directory. */
export interface PluginRoot {
	readonly name: string;
	readonly root: string;
}

/** What a plugin consists of, as POSIX paths below it. */
export interface ListedFiles {
	/** The files that change what a session does. */
	readonly files: readonly string[];
	/** The ignored directories of installed packages from which the files can import. */
	readonly packages: readonly string[];
}

/** The fields that place a plugin. Any other field belongs to the format of the harness. */
export interface MarketplaceEntry extends UnknownRecord {
	readonly name: string;
	/** A path, or an object for a remote source. */
	readonly source: string | UnknownRecord;
}

/** How a marketplace lists a plugin. */
export interface Listing {
	readonly marketplace: string;
	/** The directory of the marketplace at or above the plugin. */
	readonly root: string;
	/** The entry of the plugin as `marketplace.json` has it. */
	readonly entry: MarketplaceEntry;
}

/** A plugin at its root and what it consists of there. */
export interface LoadedPlugin extends PluginRoot, ListedFiles {
	/** Absent for a plugin that no marketplace lists. */
	readonly listing?: Listing;
}

/** A plugin under test and its scope for the harness of the session. */
export interface AgentPlugin extends LoadedPlugin {
	readonly scope: PluginScope;
}

/** The history of one thread. Its file lies in the directories of the session. */
export interface History extends ResumableHistory {
	readonly inherited?: number;
}

export interface AgentOutcome {
	readonly main?: string;
	readonly histories: readonly History[];
	/** The main thread, starting with the prompt. */
	readonly messages: readonly Message[];
	/**
	 * One entry for each run of a skill or an agent on any thread of the session, subagents included.
	 * The Runner reads the skills and the triggers of the run from it.
	 */
	readonly invoked: readonly Invoked[];
	readonly session: HarnessDescription;
	/** What the session reported in total, including what a resumed recording carried; absent without a result. */
	readonly totals?: Totals;
	/** What subagents of this session spent, when `totals` counts only the main thread. */
	readonly delegated?: Totals;
	/** The history of a recorded turn; absent when the session never started. */
	readonly recording?: ResumableHistory;
	/** The provider reported that it dropped reasoning of the history that this session continues. */
	readonly lostReasoning?: boolean;
	/** What the session read of the plugins under test. The Runner derives the excerpts that it observed from it. */
	readonly observed: SessionReads;
}

/**
 * What a session read of the plugins under test as its harness recorded it. The Runner matches the calls
 * and the outputs against the roots of the plugins; the adapter parses none of them.
 */
export interface SessionReads {
	/** The excerpts that the harness loaded without a path: invoked or injected skills, agents, and commands. */
	readonly excerpts: readonly ExcerptId[];
	/** The plugins whose loaded content the adapter could not map to an excerpt. */
	readonly whole: readonly string[];
	/**
	 * The text of the input of each tool call of every thread, subagents included: the tool name and
	 * its full input (JSON or raw), working directory included where the harness records one. A
	 * harness that attaches the files that a typed prompt mentions also gives each typed prompt.
	 */
	readonly calls: readonly string[];
	/** The text of the output of each tool call that can name the paths that it touched, such as a search or a subagent's report. */
	readonly outputs: readonly string[];
	/** The adapter could not account for every tool call of the session. The session therefore observed every loaded plugin whole. */
	readonly opaque: boolean;
}

/**
 * A skill or an agent that a session ran. One that resolves to an excerpt of a plugin under test has
 * its `plugin`, its name within the plugin, and its `excerpt`. Any other has the name as the harness
 * wrote it.
 */
export interface Invoked extends SkillRun {
	readonly kind: TriggerKind;
	readonly excerpt?: ExcerptId;
}

export interface JudgeRun extends SessionRun {
	readonly prompt: string;
	/** The system prompt of the judge. */
	readonly instructions: string;
	/** The verdict that the session must return. */
	readonly output: StandardJSONSchemaV1;
	/** The overrides that the harness accepts for a vote. */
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

/** Each call reads the lines of a JSONL file from its start. No reader holds the whole file. */
export type LogLines = () => AsyncIterable<string>;

export interface HistoryLog extends Pick<History, 'id' | 'inherited'> {
	readonly lines: LogLines;
}

/** What one session left in the formats of its harness, without the credential and the locations of this machine. */
export interface SessionLogs extends Pick<AgentOutcome, 'main'> {
	/** The JSONL that the harness wrote to `raw`. */
	readonly log: LogLines;
	readonly histories: readonly HistoryLog[];
}

/** Receives the trace of one session piece by piece. */
export interface EvidenceSink {
	readonly event: (event: TraceEvent) => Promise<void>;
	/** The bytes of a file by the `path` of its part, which starts with `+blobs/`. */
	readonly blob: (path: string, bytes: Uint8Array) => Promise<void>;
}

/** What only the whole session tells. */
export type SessionIndex = Pick<Activity, 'threads' | 'gaps'>;

export interface HarnessSessions {
	/** The shell of the agent can read no file of the user. The evidence of such a session is safe to share. */
	readonly confined: boolean;
	/**
	 * Reads the formats of the harness into the trace that graders and judges share. The Runner calls
	 * it once when a session ends. Nothing reads the formats again after that.
	 */
	readonly normalize: (
		logs: SessionLogs,
		tools: readonly ServerTool[],
		sink: EvidenceSink,
	) => Promise<SessionIndex>;
	readonly agent: (run: AgentRun) => Promise<AgentOutcome>;
	readonly judge: (run: JudgeRun) => Promise<JudgeOutcome>;
	/**
	 * The secret of the host that the sessions authenticate with. A session can print it. The Runner
	 * therefore redacts every text that it stores of a session. It never changes a file or a database. The harness redacts its raw log.
	 */
	readonly credential: string;
	/**
	 * The other spellings in which the harness writes a path, so that the Runner finds the path in each
	 * one. Every path gets the same kinds on every system, so that evidence reads the same anywhere.
	 */
	readonly spell: Spell;
}

/**
 * The other spellings in which the programs of a session write a directory keyed by kind, such as
 * the form of a shell. The harness gives every path the same kinds on every system, so that
 * evidence from one system reads the same on another.
 */
export type Aliases = Readonly<Record<string, string>>;

/** The other spellings of a path keyed by kind. */
export type Spell = (path: string) => Aliases;

/** The order in which a Harness can submit Runs and Votes for slots. */
export interface Scheduling {
	readonly runs: 'sequential' | 'parallel';
	readonly votes: 'first-then-parallel' | 'parallel';
}

/** Runs the sessions with the tool servers in this process and with its own settings, such as `claude({ model })` from `@ascendo/adapter-claude`. */
export interface Harness {
	/** Omission preserves sequential Runs and a separate first Vote for each Judge. */
	readonly scheduling?: Scheduling;
	/** Names the directories of the harness below `.ascendo/` and below the directory of the invocation, such as `claude`. */
	readonly id: string;
	/** The Runtime of the sessions, which names their built-in tools. Several harnesses can share one. */
	readonly runtime: Runtime;
	/** The version that pins what the harness does. A reused session of another version is stale. */
	readonly version: () => Promise<string>;
	/** The defaults for cases and turns. The keys, reports, and pins hold these settings. */
	readonly settings: JsonObject;
	/** Checks the section of this harness in the front matter of a case or turn. */
	readonly overrides: StandardSchemaV1<unknown, JsonObject>;
	/** Defaults and accepted overrides for votes when they differ from those of agent sessions. */
	readonly voting?: Pick<Harness, 'settings' | 'overrides'>;
	/** The harness whose sessions vote for the judges; absent when the harness judges its own runs. */
	readonly judge?: Harness;
	/** Throws when the host lacks the credentials of the harness. */
	readonly start: (host: HarnessHost) => HarnessSessions;
	/**
	 * How the sessions of this harness consume a plugin. Pure: it reads only the files that it gets.
	 * Discovery calls it for every plugin before any session. It throws `PluginSourceError` for a
	 * plugin that the harness cannot load.
	 */
	readonly scope: (plugin: PluginFiles) => PluginScope;
}

/** A plugin as the `scope` of a harness reads it. */
export interface PluginFiles {
	readonly name: string;
	/** The name of the directory of the plugin root. */
	readonly directory: string;
	/** Each listed file of the plugin keyed by its POSIX path below the plugin root, sorted by path. */
	readonly files: ReadonlyMap<string, Uint8Array>;
	/** The marketplace entry of the plugin; absent without a marketplace. */
	readonly entry?: UnknownRecord;
}

/** How the harness loads a file that it names: as a whole, or its front matter and its body apart as `splitFrontMatter` splits them. */
export type ExcerptPart = 'file' | 'front' | 'body';

/** An excerpt within its plugin, `${part}:${path}`. */
export type ExcerptKey = `${ExcerptPart}:${string}`;

/** An excerpt of a plugin, `${plugin}:${part}:${path}`. A plugin name has no `:`. */
export type ExcerptId = `${string}:${ExcerptKey}`;

/** How the names of an excerpt make the harness load it without a path. The body of a skill or an agent has one. */
export interface Activation {
	readonly kind: TriggerKind;
	/**
	 * Every name by which the harness invokes the excerpt within its plugin. The harness invokes it
	 * as `<plugin>:<name>`. No other excerpt of the plugin carries one of them for the same kind.
	 */
	readonly names: readonly string[];
	/** The excerpts of the plugin that the harness loads together with this one, such as the skills that an agent preloads. */
	readonly includes: readonly ExcerptKey[];
	/** Loading the excerpt runs code of the plugin, such as an inline shell command of a skill or a hook in its front matter. */
	readonly executes: boolean;
	/**
	 * The harness also loads the excerpt into every session, such as the body of a skill that it loads
	 * by path. The surface digest covers it. The scope lists it only for its activation.
	 */
	readonly surface: boolean;
}

/** A whole file, or the front matter or the body of a Markdown file, that enters the context of a session only on demand. */
export interface Excerpt {
	readonly path: string;
	readonly part: ExcerptPart;
	/** Absent for an excerpt that only a path mention or a declared read observes. */
	readonly activation?: Activation;
}

/** The harness loads the surface of a plugin into every session. Every excerpt that the scope does not list is surface. So is every excerpt whose activation is `surface`. */
export interface PluginScope {
	readonly excerpts: readonly Excerpt[];
	/** The plugin runs code in every session, such as hooks. */
	readonly executes: boolean;
	/** The places besides the copy where a session reaches the plugin root: the installs of the harness and the tokens of its environment. */
	readonly roots: readonly Root[];
}

export interface Root {
	/** The text before the path of the plugin, which every plugin of the place shares, such as `.codex/plugins/cache/ascendo/` or `${CLAUDE_PLUGIN_ROOT}`. */
	readonly marker: string;
	/** The path of the plugin root after the marker, such as `tracker/local/`; empty for a token that stands for the root itself. */
	readonly path: string;
}

/** A usage limit that rejected a session as the harness reports it. */
export interface RateLimit {
	readonly limit?: string;
	/** An ISO instant. */
	readonly resetsAt?: string;
}

export type {
	AudioContent,
	ImageContent,
	LinkContent,
	ResourceContent,
	ResponseContent,
	TextContent,
} from '#contract/mcp.ts';
export { CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from '#contract/tags.ts';
export type { ResourceServer } from './resources.ts';
export type { TokenUsage } from '#contract/trace.ts';
export { SessionDescription, Totals, type HarnessDescription } from './session.ts';
export type { ObjectSchema, ToolDefinition, ToolResponse, ToolServer } from './tools.ts';
