import { isolate } from '#isolate/index.ts';
import { exclusive } from '#lock/index.ts';
import type { ListOptions } from '#run/inspect/index.ts';

export type { ListOptions };

export const listCases = exclusive(
	async (input: ListOptions) => await isolate(import.meta.url, { operation: 'list', input }),
);
