import { isolate } from '#isolate.ts';
import type { ListOptions } from '#run/inspect/index.ts';
import { exclusive } from '#run/lock/index.ts';

export type { ListOptions } from '#run/inspect/index.ts';

export const listCases = exclusive(
	async (input: ListOptions) => await isolate(import.meta.url, { operation: 'list', input }),
);
