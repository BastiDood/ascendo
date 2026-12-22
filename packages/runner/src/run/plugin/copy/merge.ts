import { posix } from 'node:path';

import type { ListedFiles } from '@ascendo/core/harness';

/** What is at `path`, a POSIX path below the source; empty for the source itself. */
export interface PlacedFiles extends ListedFiles {
	readonly path: string;
}

/**
 * The files and the packages of every part, as paths below the source. Parts can overlap, such as a
 * plugin whose source is the marketplace. Each path thus counts once. Packages are a link to the
 * original. Nothing is thus laid out below them.
 */
export function mergeFiles(parts: readonly PlacedFiles[]) {
	const files = new Set<string>();
	const packages = new Set<string>();
	for (const { path, files: own, packages: linked } of parts) {
		for (const file of own) files.add(posix.join(path, file));

		for (const directory of linked) packages.add(posix.join(path, directory));
	}

	const paths = [...files, ...packages];

	return {
		files: files.values().toArray(),
		packages: packages
			.values()
			.filter(directory => !paths.some(path => path.startsWith(`${directory}/`)))
			.toArray(),
	} satisfies ListedFiles;
}
