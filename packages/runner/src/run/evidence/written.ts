import type { WorkspaceChange } from '@ascendo/core';

/** The files that a Session wrote. The start of the Session has every other one. */
export function writtenPaths(changes: readonly WorkspaceChange[]) {
	return changes.reduce<string[]>((paths, { path, status }) => {
		if (status !== 'deleted') paths.push(path);
		return paths;
	}, []);
}

/** Git would leave out other files beside one of these POSIX paths. */
export function hasGitFile(paths: Iterable<string>) {
	return Iterator.from(paths).some(path => path.split('/').some(name => isGitName(name)));
}

/** Git interprets these names in every directory. */
function isGitName(name: string) {
	switch (name) {
		case '.git':
		case '.gitattributes':
		case '.gitignore':
			return true;
		default:
			return false;
	}
}
