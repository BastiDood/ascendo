import { z } from 'zod';

/** Harness IDs form a single directory name in the Store, reports, and Pins. */
export const HarnessId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/v);
