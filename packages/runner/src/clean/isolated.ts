import { isolate } from '#isolate.ts';
import type { CleanOptions } from '#run/inspect/index.ts';
import { exclusive } from '#run/lock/index.ts';

export type { CleanOptions, CleanResult } from '#run/inspect/index.ts';

export const clean = exclusive(
	async (input: CleanOptions) => await isolate(import.meta.url, { operation: 'clean', input }),
);
