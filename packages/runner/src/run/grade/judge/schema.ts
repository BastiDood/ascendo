import { z } from 'zod';

import { StoredAgent, StoredGap, StoredStep } from '#run/evidence/schema.ts';
import { SessionDescription } from '#run/session.ts';

/** The JSON Schemas of what a Judge reads. The stored evidence parses with the same shapes. */
export const STEP_SCHEMA = compactSchema(StoredStep);
export const SESSION_SCHEMA = compactSchema(
	z.object({
		session: SessionDescription.describe(
			'How the Session went as a whole. `errors` is empty for a completed one.',
		),
		main: z.string().exactOptional().describe('The ID of the agent that got the prompt.'),
		agents: z.array(StoredAgent),
		gaps: z.array(StoredGap),
		truncated: z
			.array(z.int().positive())
			.describe('`order.start` of every step whose output lacks its middle.'),
	}),
);

/** No key is worth its tokens that tells the Judge nothing. */
function compactSchema(schema: z.ZodType) {
	const { $schema: _, ...compact } = z.toJSONSchema(schema, {
		reused: 'ref',
		override({ jsonSchema }) {
			delete jsonSchema.additionalProperties;
			delete jsonSchema.minimum;
			delete jsonSchema.exclusiveMinimum;
			delete jsonSchema.maximum;
		},
	});
	return JSON.stringify(compact);
}
