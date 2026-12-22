import type { Message } from '@ascendo/core';
import { z } from 'zod';

const StoredJson = z.json();

const Result = z.discriminatedUnion('type', [
	z.strictObject({
		type: z.enum(['success', 'error']),
		text: z.string().exactOptional(),
	}),
	z.strictObject({ type: z.literal('structured'), value: StoredJson }),
]);

const Part = z.discriminatedUnion('type', [
	z.strictObject({ type: z.literal('text'), text: z.string() }),
	z.strictObject({ type: z.literal('thinking'), text: z.string() }),
	z.strictObject({
		type: z.literal('tool_use'),
		observedAt: z.literal('completion').exactOptional(),
		id: z.string(),
		name: z.string(),
		input: StoredJson,
	}),
	z.strictObject({ type: z.literal('tool_result'), toolUseId: z.string(), result: Result }),
]);

/** One message of the main conversation of a session. */
export const StoredMessage = z.strictObject({
	error: z.string().exactOptional(),
	phase: z.enum(['commentary', 'partial_answer', 'final_answer']).exactOptional(),
	role: z.enum(['user', 'assistant']),
	parts: z.array(Part),
}) satisfies z.ZodType<Message>;
