import { z } from 'zod';

import type { Annotations as AnnotationsContract, Icon as IconContract } from '#contract/mcp.ts';

export const Annotations = z.strictObject({
	audience: z.array(z.enum(['user', 'assistant'])).exactOptional(),
	priority: z.number().min(0).max(1).exactOptional(),
	lastModified: z.iso.datetime({ offset: true }).exactOptional(),
} satisfies Record<keyof AnnotationsContract, z.ZodType>);

export const Icon = z.strictObject({
	src: z.string(),
	mimeType: z.string().exactOptional(),
	sizes: z.array(z.string()).exactOptional(),
	theme: z.enum(['light', 'dark']).exactOptional(),
} satisfies Record<keyof IconContract, z.ZodType>);

export const JsonObject = z.record(z.string(), z.json());
export type JsonObject = z.infer<typeof JsonObject>;
