import type { StandardJSONSchemaV1, StandardSchemaV1 } from '@standard-schema/spec';
import type { Except, NonEmptyTuple, Promisable, UnknownRecord } from 'type-fest';

import type { TriggerKind } from '#contract/grade.ts';
import type { Runtime } from '#contract/runtimes.ts';
import type { AdapterSettings } from '#contract/settings.ts';
import type { EvidenceGap, ServerTool, SkillRun } from '#contract/trace.ts';
import { AscendoError } from '#errors.ts';

import type { SessionRecord, Thread } from './records.ts';
import { type HarnessDescription, Totals } from './session.ts';
import type { JudgeDatabase, ToolServer } from './tools.ts';

/** What every session of one invocation shares. */
export interface HarnessHost {
	/** Protected Invocation directory. Create private children here for short-lived Runtime files. */
	readonly directory: string;
	/** The host environment supplied to the Harness at startup. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** After a rejection, no session of the invocation can succeed. */
	readonly onRateLimit: (limit: RateLimit) => void;
}

/** Directories shared by all Votes on the same Evidence. */
interface SessionHome {
	/**
	 * `HOME` of the Session. Votes of one Attempt share it.
	 */
	readonly home: string;
	/** The working directory, below `home`, which the caller prepares. */
	readonly cwd: string;
	/**
	 * A directory outside `home` that Votes of one Attempt share. A
	 * harness that keeps state outside the home keeps it here, such as `CODEX_HOME` of `codex()`.
	 */
	readonly state: string;
}

/** Inputs specific to one agent Session or one Vote. */
interface SessionRun<Settings> {
	/** Effective settings after the Runner applies the overrides for this Session. */
	readonly settings: Settings;
	/** A private temporary directory for this Session. The caller removes it. */
	readonly temp: string;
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

export interface AgentRun<Settings extends AdapterSettings = AdapterSettings>
	extends SessionHome, SessionRun<Settings> {
	readonly servers: readonly ToolServer[];
	readonly prompt: string;
	/** The plugins under test, each at its read-only copy; none in the baseline condition. */
	readonly plugins: readonly AgentPlugin[];
	/** The history of the message before. */
	readonly continues?: ContinuedHistory;
}

/**
 * The history of a session as the harness wrote it. The Runner replaces only a printed
 * credential before it stores the history. The model keeps its reasoning and the provider keeps its
 * prompt cache only while every byte and the ID stay the same.
 */
export interface ResumableHistory {
	readonly id: string;
	/** The JSONL file. */
	readonly file: string;
}

/** The harness continues a copy below `home` so that the history stays the same for every session. */
export interface ContinuedHistory extends ResumableHistory {
	/** The directories of each session that wrote a part of the history, the latest first. */
	readonly places: readonly SessionPlace[];
}

/** A history keeps naming files in the directories of the session that wrote it. Both are gone. */
export interface SessionPlace extends Pick<SessionHome, 'cwd'> {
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
	/** A path or an object for a remote source. */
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
	readonly scope: Pick<PluginScope, 'excerpts' | 'installation'>;
}

/** The history of one thread. Its file lies in the directories of the session. */
export interface History extends ResumableHistory {
	readonly inherited?: number;
}

export interface AgentOutcome {
	/** The ID of the history that the next message continues; absent when the session never started. */
	readonly main?: string;
	readonly histories: readonly History[];
	/**
	 * One entry for each run of a skill or an agent on any thread of the session, subagents included.
	 * The Runner reads the skills and the triggers of the run from it.
	 */
	readonly invoked: readonly Invoked[];
	readonly session: HarnessDescription;
	/** What the session reported in total, including what a resumed history carried; absent without a result. */
	readonly totals?: Totals;
	/** What the subagents of this session spent. Present only when `totals` leaves them out. */
	readonly delegated?: Totals;
	/** The provider reported that it dropped reasoning of the history that this session continues. */
	readonly lostReasoning?: boolean;
	/** The session named a skill or an agent that the adapter could not map. It can be any of a loaded plugin. */
	readonly unmapped?: true;
	/** A call ran that no record holds, such as a command that never ended. */
	readonly unrecorded?: true;
}

/**
 * A skill or an agent that a session ran. One that resolves to an excerpt of a plugin under test has
 * its `plugin`, its name within the plugin, and its `excerpt`. Any other has the name as the harness
 * wrote it.
 */
export interface Invoked extends SkillRun {
	readonly threadId?: string;
	readonly kind: InvocableKind;
	readonly excerpt?: ExcerptId;
}

export interface JudgeSetup extends SessionHome {
	readonly databases: ReadonlyMap<string, JudgeDatabase> | undefined;
	/** Register shared resources here as they open. The Runner closes them after grading. */
	readonly resources: Pick<AsyncDisposableStack, 'use' | 'defer'>;
	/** The system prompt of the judge. */
	readonly instructions: string;
	/** The verdict that the session must return. */
	readonly output: StandardJSONSchemaV1;
}

export interface JudgeRun<
	Settings extends AdapterSettings = AdapterSettings,
> extends SessionRun<Settings> {
	readonly prompt: string;
}

export type CastVote<Settings extends AdapterSettings = AdapterSettings> = (
	run: JudgeRun<Settings>,
) => Promise<JudgeOutcome>;

export interface JudgeOutput {
	readonly type: 'output';
	/** What the model returned, which the caller validates. */
	readonly value: unknown;
}

export interface JudgeFailure {
	readonly type: 'failure';
	readonly reason: 'missing_result' | 'session_error';
}

/** Only this outcome permits a fresh Vote on the same Evidence. */
export interface InvalidJudgeOutput {
	readonly type: 'invalid_output';
	readonly reason: 'missing_output' | 'invalid_json' | 'structured_output_retries';
}

export interface JudgeOutcome {
	readonly session: HarnessDescription;
	readonly totals?: Totals;
	readonly result: JudgeOutput | JudgeFailure | InvalidJudgeOutput;
}

/** Each call reads the lines of a JSONL file from its start. No reader holds the whole file. */
export type LogLines = () => AsyncIterable<string>;

export interface HistoryLog extends Pick<History, 'id' | 'inherited'> {
	readonly lines: LogLines;
}

/**
 * What one session left in the formats of its harness. Placeholders replace the
 * credential and the locations of this machine.
 */
export interface SessionLogs extends Pick<AgentOutcome, 'main'> {
	/** The JSONL that the harness wrote to `raw`. */
	readonly log: LogLines;
	readonly histories: readonly HistoryLog[];
}

/** Receives one session piece by piece. */
export interface EvidenceSink {
	readonly record: (record: SessionRecord) => void;
	/** The bytes of a file by the `path` of its part, which starts with `+blobs/`. */
	readonly blob: (path: string, bytes: Uint8Array) => Promise<void>;
}

/** What only the whole session tells. */
export interface SessionIndex {
	readonly threads: readonly Thread[];
	readonly gaps: readonly EvidenceGap[];
}

export interface HarnessSessions<
	Agent extends AdapterSettings = AdapterSettings,
	Vote extends AdapterSettings = AdapterSettings,
> {
	/**
	 * Reads the formats of the harness into records. The Runner joins them into the transcript. The Runner calls
	 * it once when a session ends. Nothing reads the formats again after that.
	 */
	readonly normalize: (
		logs: SessionLogs,
		tools: readonly ServerTool[],
		sink: EvidenceSink,
	) => Promise<SessionIndex>;
	readonly agent: (run: AgentRun<Agent>) => Promise<AgentOutcome>;
	/** Prepare database Tools only for the databases supplied in `setup`. Concurrent Votes may come from different Judges. */
	readonly prepareJudge: (setup: JudgeSetup) => Promisable<CastVote<Vote>>;
	/**
	 * The secret of the host that the sessions authenticate with. A session can print it. The Runner
	 * therefore redacts every text that it stores of a session. It never changes a file or a database. The harness redacts its raw log.
	 */
	readonly credential: string;
	/**
	 * The other spellings in which the harness writes a path so that the Runner
	 * finds the path in each one. Every path gets the same kinds on every system so
	 * that evidence reads the same anywhere.
	 */
	readonly spell: Spell;
}

/**
 * The other spellings in which the programs of a session write a directory keyed by kind, such as
 * the form of a shell. The harness gives every path the same kinds on every system so that evidence
 * from one system reads the same on another.
 */
export type Aliases = Readonly<Record<string, string>>;

/** The other spellings of a path keyed by kind. */
export type Spell = (path: string) => Aliases;

/** The first Session can write a prompt prefix that the ones after it read from the cache of the provider. */
type Order = 'first-then-parallel' | 'parallel';

/** The order in which a Harness can submit Runs and Votes for slots. */
export interface Scheduling {
	/** The Runs of one Case in one Condition. */
	readonly runs: Order;
	/** The Votes of one Judge on one Run. */
	readonly votes: Order;
}

type OverridesOf<T> = string extends keyof T ? AdapterSettings : Partial<T>;

export class HarnessSettingsError extends AscendoError {
	override readonly name = 'HarnessSettingsError';
	readonly harness: string;

	constructor(harness: string, options: ErrorOptions) {
		super(`Invalid settings for Harness \`${harness}\`.`, options);
		this.harness = harness;
	}
}

interface Voting<Settings> {
	/** Extra Sessions allowed per Vote after invalid output. Defaults to `1`. */
	readonly maxRetries?: number;
	readonly settings: Settings;
	readonly overrides: StandardSchemaV1<unknown, OverridesOf<Settings>>;
	/** Independent Vote settings when no Judge Harness is selected. */
	readonly defaults: Settings;
}

/**
 * A Suite can list Harnesses with different Session inputs. Only the Runner supplies those
 * inputs after Discovery checks the settings against the corresponding override schema.
 */
export interface HarnessConfig extends Except<Harness, 'start' | 'judge'> {
	readonly judge?: HarnessConfig;
	readonly start: (host: HarnessHost) => HarnessSessions<never, never>;
}

export interface Harness<
	Agent extends AdapterSettings = AdapterSettings,
	Vote extends AdapterSettings = Agent,
> {
	/** Omission lets the first Run and the first Vote finish before the others start. */
	readonly scheduling?: Scheduling;
	/** Names the directories of the harness below `.ascendo/` and below the directory of the invocation, such as `claude`. */
	readonly id: string;
	/** The Runtime of the sessions, which names their built-in tools. Several harnesses can share one. */
	readonly runtime: Runtime;
	/** The version that pins what the harness does. A reused session of another version is stale. */
	readonly version: () => Promise<string>;
	/** The defaults for Cases. The keys, reports, and pins hold these settings. */
	readonly settings: Agent;
	/** Checks the section of this harness in the front matter of a Case. */
	readonly overrides: StandardSchemaV1<unknown, OverridesOf<Agent>>;
	/** Defaults and accepted overrides for votes when they differ from those of agent sessions. */
	readonly voting?: Voting<Vote>;
	/** The harness whose sessions vote for the judges; absent when the harness judges its own runs. */
	readonly judge?: Harness<Agent, Vote>;
	/** Throws when the host lacks the credentials of the harness. */
	readonly start: (host: HarnessHost) => HarnessSessions<Agent, Vote>;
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

/** What a harness loads by its name. No name invokes a file. */
export type InvocableKind = Exclude<TriggerKind, 'file'>;

/** An excerpt of a plugin, `${plugin}:${part}:${path}`. A plugin name has no `:`. */
export type ExcerptId = `${string}:${ExcerptKey}`;

/** How the names of an excerpt make the harness load it without a path. The body of a skill or an agent has one. */
export interface Activation {
	readonly kind: InvocableKind;
	/**
	 * Every name by which the harness invokes the excerpt within its plugin. The harness invokes it
	 * as `<plugin>:<name>`. No other excerpt of the plugin carries one of them for the same kind.
	 */
	readonly names: NonEmptyTuple<string>;
	/** The excerpts of the plugin that the harness loads together with this one, such as the skills that an agent preloads. */
	readonly includes: readonly ExcerptKey[];
	/** Loading the excerpt runs code of the plugin that no record of the session shows, such as a hook in the front matter of a skill. */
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
	/** Absent for a file that no name invokes. Only a mention or a declared read observes it. */
	readonly activation?: Activation;
}

/** Code of a plugin that the harness starts without a call of the agent, such as the command of a hook. */
export interface StartCommand {
	/** The file that holds it; absent for the marketplace entry. */
	readonly source?: string;
	/** The texts that tell what runs, such as a command and each of its arguments. Null when no text tells it. */
	readonly texts: readonly string[] | null;
	/** The harness reports each run with a `hook` record of this event. Code without an event counts in every session. */
	readonly event?: string;
}

/** The code of a plugin that can run in a session although no call names its path. */
export interface Startup {
	readonly commands: readonly StartCommand[];
	/** The files that a shell of the session runs by their bare names, such as those in `bin/`. */
	readonly programs: readonly string[];
}

/** The harness loads the surface of a plugin into every session. Every excerpt that the scope does not list is surface. So is every excerpt whose activation is `surface`. */
export interface PluginScope {
	readonly excerpts: readonly Excerpt[];
	readonly startup: Startup;
	/** The places besides the copy where a session reaches the plugin root: the installs of the harness and the tokens of its environment. */
	readonly roots: readonly Root[];
	/** Adapter-owned data for installation. The Runner passes it to sessions without hashing or interpreting it. */
	readonly installation?: unknown;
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
export type {
	CompactionRecord,
	Content,
	ContentRecord,
	HiddenCallRecord,
	HookRecord,
	ThreadRecord,
	ToolCompletion,
	ToolInput,
	ToolRequest,
} from './records.ts';
export type { SessionRecord, Thread };
export type { ResourceServer } from './resources.ts';
export type { TokenUsage } from '#contract/trace.ts';
export { SessionDescription } from './session.ts';
export { Totals, type HarnessDescription };
export type { ObjectSchema, ToolDefinition, ToolResponse } from './tools.ts';
export type { JudgeDatabase, ToolServer };
