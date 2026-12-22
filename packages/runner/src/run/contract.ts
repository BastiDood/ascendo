import type { CommandOutcome, Mode, PinConflict, Progress, RunRecord } from '@ascendo/reporter';

import type { HarnessReport } from '#report.ts';

import type { REFRESH_SCOPES } from './mode.ts';
import type { SuiteSource } from './prepare.ts';

export type { HarnessReport } from '#report.ts';
export type { Mode, Progress } from '@ascendo/reporter';

interface RunInput extends SuiteSource {
	readonly mode: Mode;
	/** Selects the cases whose ID or group matches one of them; without a glob, every case of the suite runs. */
	readonly globs: readonly string[];
	/** The environment of the host. The harness takes its credentials and nothing else from it. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Replaces selected chains and their recordings in all conditions or in the named condition. */
	readonly refresh?: (typeof REFRESH_SCOPES)[number];
	/** Finished runs stay in the cache and in the report. */
	readonly signal: AbortSignal;
}

/** Only these inputs cross the worker boundary. Callbacks stay with the caller. */
export interface EvaluationOptions extends RunInput {
	readonly startedAt: string;
}

export interface RunOptions extends RunInput {
	readonly onEvent?: ((event: InvocationEvent) => void) | undefined;
	/** Finish derived output before clean can delete the reports. */
	readonly present?: (reports: readonly HarnessReport[], html: string) => Promise<void>;
}

export type InvocationEvent = ConflictEvent | PlannedEvent | FinishedEvent;
interface ConflictEvent {
	readonly type: 'conflict';
	readonly conflict: PinConflict;
}
/** The total changed before another run finished. */
interface PlannedEvent {
	readonly type: 'planned';
	readonly progress: Progress;
}
interface FinishedEvent {
	readonly type: 'finished';
	readonly run: RunRecord;
	readonly progress: Progress;
}
export interface RunResult {
	readonly reports: readonly HarnessReport[];
	readonly outcome: CommandOutcome;
}
