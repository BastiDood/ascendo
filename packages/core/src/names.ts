import { posix } from 'node:path';

/** The file name of `file` without its directory and its `.ts` extension. */
export function stemOf(file: string) {
	return posix.basename(file, '.ts');
}

/** A public module stem that is not a test or a declaration file. */
export function isModule(stem: string) {
	return isPublic(stem) && !stem.endsWith('.test') && !stem.endsWith('.d');
}

/** A `+` name has a fixed role and a `_` name is private; any other name is an ID. */
export function isPublic(name: string) {
	return !name.startsWith('+') && !name.startsWith('_');
}
