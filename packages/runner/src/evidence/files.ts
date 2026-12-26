import { join } from 'node:path';

import { BLOBS } from '@ascendo/adapter/evidence';

export type EvidenceFiles = ReturnType<typeof filesOf>;

/** Where the evidence of a session keeps each part. */
export function filesOf(directory: string) {
	return {
		/** Every step of every agent. */
		transcript: join(directory, '+transcript.jsonl'),
		/** The agents, the gaps, and the connected Fake Servers. */
		manifest: join(directory, '+evidence.json'),
		/** The inline files, which the transcript names. */
		blobs: join(directory, BLOBS),
		/** What only a reader of the evidence needs of the session record. */
		details: join(directory, '+details.json'),
		/** The scores with the texts of the graders. */
		scores: join(directory, '+scores'),
		databases: join(directory, '+databases'),
		/** The files that the session created or modified at their paths in the workspace. */
		workspace: join(directory, '+workspace'),
	};
}
