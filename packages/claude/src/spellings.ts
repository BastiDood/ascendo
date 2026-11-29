import { tmpdir } from 'node:os';
import { win32 } from 'node:path';

/**
 * The spellings in which a session writes a path besides the native one. `drive` is the form that
 * Claude Code writes in its Git context: `/c/Users/…` for `C:\Users\…`. `shell` is the form that the
 * Bash tool prints on Windows, where it is Git Bash. Any other path, such as a POSIX one, stays as it
 * is, so that every system gives the same kinds.
 */
export function spell(path: string) {
	return spellIn(tmpdir(), path);
}

/** `spell` with the temp folder of the machine, which Git Bash mounts as `/tmp`. */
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

function driveOf(path: string) {
	const { root } = win32.parse(path);
	const drive = /^(?<letter>[A-Za-z]):[\\\/]$/v.exec(root);
	const letter = drive?.groups?.letter;
	if (typeof letter === 'undefined') return path;

	const segments = path.slice(root.length).split(/[\\\/]/v);
	return `/${[letter.toLowerCase(), ...segments].join('/')}`;
}
