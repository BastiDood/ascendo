import type { EffortLevel, ThinkingConfig } from '@anthropic-ai/claude-agent-sdk';

export interface ModelSettings {
	/** Model ID or alias. */
	readonly model?: string;
	readonly effort?: EffortLevel;
	readonly thinking?: ThinkingConfig;
}

export interface RunSettings extends ModelSettings {
	readonly model: string;
}

export interface Models {
	/** The agent under test. */
	readonly run: RunSettings;
	/** LLM-backed tool handlers. Each unset field falls back to `run`. */
	readonly mock?: ModelSettings;
	/** `+graders/*.md` judges. Each unset field falls back to `run`. */
	readonly judge?: ModelSettings;
}

/** The default export of `evals/+config.ts`. */
export interface Config {
	readonly models: Models;
	/** Runs per case. Defaults to 3. */
	readonly runs?: number;
	/** Also runs each case without the plugin, as a baseline. Defaults to false. */
	readonly ablation?: boolean;
	/** The most sessions that run at the same time: agent sessions, judge votes, and turn recordings together. Defaults to 1. */
	readonly concurrency?: number;
}
