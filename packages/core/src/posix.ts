import { isAbsolute, posix, relative, sep } from 'node:path';

/** The POSIX path of `path` relative to `directory`; absent when `path` is outside `directory`. */
export function posixBelow(directory: string, path: string) {
	const below = relative(directory, path);
	// Another drive on Windows gives an absolute path.
	if (isAbsolute(below) || below === '..' || below.startsWith(`..${sep}`)) return;

	return toPosix(below);
}

export function toPosix(path: string) {
	return path.split(sep).join(posix.sep);
}
