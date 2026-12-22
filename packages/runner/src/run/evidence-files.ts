import type { WorkspaceChange } from '@ascendo/core';
import { z } from 'zod';

export const Change = z.strictObject({
	path: z.string(),
	status: z.enum(['created', 'modified', 'deleted']),
}) satisfies z.ZodType<WorkspaceChange>;

/** Only these portable Session artifacts contribute to the grading evidence digest. */
export const MESSAGES = 'messages.jsonl';
export const EVENTS = 'events.jsonl';
export const MANIFEST = 'evidence.json';
/** The Harness names each file below it in the events. */
export const BLOBS = 'blobs';
export const GRADING_FILES = [MESSAGES, EVENTS, MANIFEST];
