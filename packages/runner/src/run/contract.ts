import {
	CONDITIONS,
	type CommandOutcome,
	type Mode,
	type PinConflict,
	type Progress,
	type RunRecord,
} from '@ascendo/reporter';

import type { HarnessReport } from '#reports/file.ts';
import type { SuiteSource } from '#suite/index.ts';

export type { HarnessReport };
export type { Mode, Progress };

export type RefreshScopes = typeof REFRESH_SCOPES;
/** What `--refresh` can replace. */
export const REFRESH_SCOPES = ['all', ...CONDITIONS] as const;

interface RunInput extends SuiteSource {
	readonly mode: Mode;
	/** Selects the cases whose ID or group matches one of them; without a glob, every case of the suite runs. */
	readonly globs: readonly string[];
	/** The host environment supplied to each Harness at startup. */
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Replaces selected chains in all conditions or in the named condition. */
	readonly refresh?: RefreshScopes[number];
	/** Finished runs stay in the cache and in the report. */
	readonly signal: AbortSignal;
}

/** Only these inputs cross the worker boundary. Callbacks stay with the caller. */
export interface EvaluationOptions extends RunInput {
	readonly startedAt: string;
}

export interface RunOptions extends RunInput {
	readonly onEvent: (event: InvocationEvent) => void;
	/** Finish derived output before clean can delete the reports. */
	readonly present?: (reports: readonly HarnessReport[], html: string) => Promise<void>;
}

export type InvocationEvent = ConflictEvent | PlannedEvent | FinishedEvent | LimitEvent;
interface LimitEvent {
	readonly type: 'limit';
	readonly message: string;
}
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
	readonly outcome: CommandOutcome<HarnessReport>;
}
