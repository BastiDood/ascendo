import type { WorkspaceChange } from '@ascendo/core';
import { ascending } from 'd3-array';

export function diffHashes(
	before: ReadonlyMap<string, string>,
	after: ReadonlyMap<string, string>,
) {
	const changes: WorkspaceChange[] = [];
	for (const [path, hash] of after) {
		const previous = before.get(path);
		if (previous !== hash) {
			changes.push({
				path,
				status: typeof previous === 'undefined' ? 'created' : 'modified',
			});
		}
	}

	for (const path of before.keys()) {
		if (!after.has(path)) changes.push({ path, status: 'deleted' });
	}

	return changes.sort(({ path: a }, { path: b }) => ascending(a, b));
}
