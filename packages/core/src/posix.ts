import { posix, sep } from 'node:path';

export function toPosix(path: string) {
	return path.split(sep).join(posix.sep);
}
