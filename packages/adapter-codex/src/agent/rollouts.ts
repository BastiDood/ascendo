import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ifExists } from '@ascendo/adapter/files';

/** A rollout file that Codex wrote below `sessions/` of `CODEX_HOME`, one per thread. */
export interface Rollout {
	readonly name: string;
	readonly text: string;
}

/** Every rollout of the session, subagent threads included. A session that started no thread has none. */
export async function readRollouts(codexHome: string) {
	const entries = await ifExists(
		async () =>
			await readdir(join(codexHome, 'sessions'), { recursive: true, withFileTypes: true }),
	);
	return typeof entries === 'undefined'
		? []
		: await Promise.all(
				entries
					.filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
					.map(async ({ parentPath, name }) => ({
						name,
						text: await readFile(join(parentPath, name), 'utf8'),
					})),
			);
}
