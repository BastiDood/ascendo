import { exclusive } from '#lock/index.ts';
import { listCases as inspect } from '#run/inspect/index.ts';

export type { ListOptions } from '#run/inspect/index.ts';

export const listCases = exclusive(inspect);
