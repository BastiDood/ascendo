import { listCases as inspect } from '#run/inspect/index.ts';
import { exclusive } from '#run/lock/index.ts';

export type { ListOptions } from '#run/inspect/index.ts';

export const listCases = exclusive(inspect);
