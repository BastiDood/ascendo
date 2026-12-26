import { exclusive } from '#lock/index.ts';

import { clean as prune, measure as measureAll } from './index.ts';

export type { SuiteSource } from '#suite/index.ts';
export { CLEANUPS, type CleanOptions, type Cleanup, type Measured } from './scopes.ts';

export const clean = exclusive(prune);
export const measure = exclusive(measureAll);
