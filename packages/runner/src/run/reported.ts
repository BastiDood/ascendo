import type { AgentOutcome, ExcerptId, JudgeOutcome } from '@ascendo/core/harness';
import type { Except } from 'type-fest';
import { z } from 'zod';

import { StoredMessage } from './evidence/messages.ts';
import { SessionDescription, Totals } from './session.ts';

export const StoredExcerptId = z.templateLiteral([
	z.string(),
	':',
	z.enum(['file', 'front', 'body']),
	':',
	z.string(),
]) satisfies z.ZodType<ExcerptId>;

const { costUsd: _, usage: __, ...described } = SessionDescription.shape;
const Description = z.strictObject(described);

/** What the harness reports of an agent session besides the files that it left. */
export const ReportedAgent = z.strictObject({
	main: z.string().exactOptional(),
	messages: z.array(StoredMessage),
	invoked: z.array(
		z.strictObject({
			kind: z.enum(['skill', 'agent']),
			threadId: z.string().exactOptional(),
			plugin: z.string().exactOptional(),
			name: z.string(),
			excerpt: StoredExcerptId.exactOptional(),
		}),
	),
	session: Description,
	totals: Totals.exactOptional(),
	delegated: Totals.exactOptional(),
	lostReasoning: z.boolean().exactOptional(),
	observed: z.strictObject({
		excerpts: z.array(StoredExcerptId),
		whole: z.array(z.string()),
		calls: z.array(z.string()),
		outputs: z.array(z.string()),
		opaque: z.boolean(),
	}),
}) satisfies z.ZodType<Except<AgentOutcome, 'histories' | 'recording'>>;

export const ReportedJudge = z.strictObject({
	session: Description,
	totals: Totals.exactOptional(),
	result: z.discriminatedUnion('type', [
		z.strictObject({ type: z.literal('output'), value: z.unknown() }),
		z.strictObject({ type: z.literal('failure'), reason: z.string() }),
	]),
}) satisfies z.ZodType<JudgeOutcome>;
