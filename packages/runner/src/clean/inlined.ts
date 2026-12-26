import { exclusive } from '#lock/index.ts';
import { clean as prune, measure as measureAll } from '#run/inspect/index.ts';

export type { SuiteSource } from '#suite/index.ts';
export { CLEANUPS, type CleanOptions, type Cleanup, type Measured } from '#run/inspect/scopes.ts';

export const clean = exclusive(prune);
export const measure = exclusive(measureAll);
