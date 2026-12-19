import { execute, type RunOptions } from './execute.ts';
import { evaluate } from './index.ts';

export type { RunOptions, RunResult } from './execute.ts';
export { REFRESH_SCOPES } from './mode.ts';
export type { HarnessReport, InvocationEvent, Progress, Mode } from './index.ts';

/** Use once per module cache. */
export async function runSuite(options: RunOptions) {
	return await execute(options, evaluate);
}
