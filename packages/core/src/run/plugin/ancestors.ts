import { dirname } from 'node:path';

/** The directories from `top` down to the parent of `path`. */
export function ancestorsOf(path: string, top: string): readonly string[] {
	if (path === top) return [];

	const parent = dirname(path);
	return [...ancestorsOf(parent, top), parent];
}
