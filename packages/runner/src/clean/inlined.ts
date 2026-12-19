import { clean as prune } from '#run/inspect/index.ts';
import { exclusive } from '#run/lock/index.ts';

export type { CleanOptions, CleanResult } from '#run/inspect/index.ts';

export const clean = exclusive(prune);
