import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { ifExists } from '@ascendo/adapter/files';

/** A rollout file that Codex wrote below `sessions/` of `CODEX_HOME`, one per thread. */
export interface Rollout {
	readonly name: string;
	readonly file: string;
}

/** Every rollout of the session, subagent threads included. A session that started no thread has none. */
export async function listRollouts(codexHome: string) {
	const entries = await ifExists(
		async () =>
			await readdir(join(codexHome, 'sessions'), { recursive: true, withFileTypes: true }),
	);
	const rollouts: Rollout[] = [];
	if (typeof entries === 'undefined') return rollouts;
	for (const entry of entries) {
		const { name, parentPath } = entry;
		if (entry.isFile() && name.endsWith('.jsonl')) {
			rollouts.push({ name, file: join(parentPath, name) });
		}
	}
	return rollouts;
}
