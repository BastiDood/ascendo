import type { WorkspaceChange } from '@ascendo/core';
import { z } from 'zod';

export const Change = z.strictObject({
	path: z.string(),
	status: z.enum(['created', 'modified', 'deleted']),
}) satisfies z.ZodType<WorkspaceChange>;

/** Only these portable Session artifacts contribute to the grading evidence digest. */
export const MESSAGES = 'messages.jsonl';
export const LOG = 'log.jsonl';
export const MANIFEST = 'evidence.json';
export const TRANSCRIPTS = 'transcripts';
export const GRADING_FILES = [MESSAGES, LOG, MANIFEST, TRANSCRIPTS];
