import { isolate } from '#isolate.ts';
import type { CleanOptions } from '#run/inspect/scopes.ts';
import { exclusive } from '#run/lock/index.ts';

export { CLEANUPS, type Cleanup, type Measured } from '#run/inspect/scopes.ts';
export type { CleanOptions };

export const clean = exclusive(
	async (input: CleanOptions) => await isolate(import.meta.url, { operation: 'clean', input }),
);
