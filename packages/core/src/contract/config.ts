import type { DatabaseAdapter } from '#adapter/database.ts';
import type { EndpointHarness, ProcessHarness } from '#adapter/harness.ts';
import type { McpHost } from '#adapter/mcp.ts';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export interface AdaptiveThinking {
	readonly type: 'adaptive';
}

export interface DisabledThinking {
	readonly type: 'disabled';
}

export interface EnabledThinking {
	readonly type: 'enabled';
	readonly budgetTokens?: number;
}

export type Thinking = AdaptiveThinking | DisabledThinking | EnabledThinking;

export interface ModelSettings {
	/** Model ID or alias. */
	readonly model?: string;
	readonly effort?: Effort;
	readonly thinking?: Thinking;
}

export interface RunSettings extends ModelSettings {
	readonly model: string;
}

/** The settings of one agent session: the run settings with the overrides of its case or turn. */
export interface SessionSettings extends RunSettings {
	readonly maxTurns?: number;
	readonly maxBudgetUsd?: number;
}

export interface Models {
	/** The agent under test. */
	readonly run: RunSettings;
	/** `+graders/*.md` judges. Each unset field falls back to `run`. */
	readonly judge?: ModelSettings;
}

interface ConfigBase {
	/** The schema layer of the fake servers. Without one, `db` is a `DatabaseSync` and `+schema.ts` is an error. */
	readonly database?: DatabaseAdapter;
	readonly models: Models;
	/** The most sessions that run at the same time: agent sessions, judge votes, and turn recordings together. Defaults to 1. */
	readonly concurrency?: number;
	/** The plugins that every case loads together, by name, unless a case or a turn names its own. Defaults to every plugin of the plugin source. */
	readonly plugins?: readonly string[];
}

/** A harness that runs the fake servers in this process needs no MCP host. */
export interface ProcessConfig extends ConfigBase {
	readonly harness: ProcessHarness;
	readonly mcp?: never;
}

/** A harness in another process needs an MCP host when the suite has servers. */
export interface EndpointConfig extends ConfigBase {
	readonly harness: EndpointHarness;
	readonly mcp?: McpHost;
}

/** The default export of `evals/+config.ts`. */
export type Config = ProcessConfig | EndpointConfig;
