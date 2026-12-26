import { z } from 'zod';

export type AdapterSettings = z.infer<typeof AdapterSettings>;
/** The settings of an adapter as plain JSON. Only the adapter knows their meaning. */
export const AdapterSettings = z.record(z.string(), z.json());
