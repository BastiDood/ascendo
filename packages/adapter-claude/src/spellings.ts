import { win32 } from 'node:path';

/**
 * The spellings in which a session writes a path besides the native one. `drive` is the form that
 * Claude Code writes in its Git context: `/c/Users/...` for `C:\Users\...`. `shell` is the form that the
 * Bash tool prints on Windows, where it is Git Bash, which mounts `temp`, the temp folder of the
 * machine, as `/tmp`. Any other path, such as a POSIX one, stays as it is, so that every system
 * gives the same kinds.
 */
export function spellIn(temp: string, path: string) {
	return { drive: driveOf(path), shell: shellOf(path, temp) };
}

/**
 * Git Bash spells a path through the mount table of Git for Windows, which mounts the temp folder of
 * the user as `/tmp` (`none /tmp usertemp`) and every drive by its letter (`none / cygdrive`).
 */
export function shellOf(path: string, temp: string) {
	const inside = win32.relative(temp, path);
	const isTemp = driveOf(temp) !== temp && !inside.startsWith('..') && !win32.isAbsolute(inside);
	if (!isTemp) return driveOf(path);

	return inside === '' ? '/tmp' : `/tmp/${inside.split(win32.sep).join('/')}`;
}

/** The drive form of a path. Claude Code also converts a Windows path to it before it matches a permission rule. */
export function driveOf(path: string) {
	// The root of a drive is its letter, a `:`, and a separator. `win32` reads only `A` to `Z` as a letter.
	const { root } = win32.parse(path);
	if (root.length !== 3 || root.charAt(1) !== ':') return path;

	const letter = root.charAt(0).toLowerCase();
	return `/${letter}/${path.slice(root.length).replaceAll('\\', '/')}`;
}
