import { isolate } from '#isolate/index.ts';

import { bindRun } from './execute.ts';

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

export const runSuite = bindRun(
	async (input, onEvent) => await isolate(import.meta.url, { operation: 'run', input }, onEvent),
);
