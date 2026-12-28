import { bindRun } from './execute.ts';
import { evaluate } from './index.ts';

export type {
	HarnessReport,
	InvocationEvent,
	Mode,
	Progress,
	RefreshScopes,
	RunOptions,
	RunResult,
} from './contract.ts';
export { REFRESH_SCOPES } from './contract.ts';

/** Use once per module cache. */
export const runSuite = bindRun(evaluate);
