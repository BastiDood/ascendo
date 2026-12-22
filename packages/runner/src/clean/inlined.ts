import { clean as prune, measure as measureAll } from '#run/inspect/index.ts';
import { exclusive } from '#run/lock/index.ts';

export type { SuiteSource } from '#run/prepare.ts';
export { CLEANUPS, type CleanOptions, type Cleanup, type Measured } from '#run/inspect/scopes.ts';

export const clean = exclusive(prune);
export const measure = exclusive(measureAll);
