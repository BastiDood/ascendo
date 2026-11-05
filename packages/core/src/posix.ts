import { posix, sep } from 'node:path';

/** Rewrites a native path with POSIX separators. */
export function toPosix(path: string) {
	return path.split(sep).join(posix.sep);
}
