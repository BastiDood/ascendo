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

// The paths below are POSIX paths below a plugin root. The root itself is empty.

/** Each directory above `path`, nearest first. The root is not among them. */
export function* ancestorsOf(path: string) {
	for (let parent = directoryOf(path); parent !== ''; parent = directoryOf(parent)) yield parent;
}

/** The parent of `path`, or empty at the root. */
export function directoryOf(path: string) {
	const slash = path.lastIndexOf('/');
	return slash === -1 ? '' : path.slice(0, slash);
}

/** Whether `path` is `directory` or below it. Every path is below the root. */
export function isAtOrBelow(directory: string, path: string) {
	return directory === '' || path === directory || path.startsWith(`${directory}/`);
}

/** `path` without `.` segments, resolvable `..` segments, and a trailing slash. */
export function normalizePath(path: string) {
	const normal = posix.normalize(path);
	const trimmed = normal.endsWith('/') ? normal.slice(0, -1) : normal;
	return trimmed === '.' ? '' : trimmed;
}
