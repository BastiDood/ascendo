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
	const placed = parts.map(({ path, files, packages }) => ({
		files: files.map(file => posix.join(path, file)),
		packages: packages.map(directory => posix.join(path, directory)),
	}));

	const files = new Set(placed.flatMap(({ files }) => files));
	const packages = new Set(placed.flatMap(({ packages }) => packages));
	const paths = [...files, ...packages];

	return {
		files: files.values().toArray(),
		packages: packages
			.values()
			.toArray()
			.filter(directory => !paths.some(path => path.startsWith(`${directory}/`))),
	} satisfies ListedFiles;
}
