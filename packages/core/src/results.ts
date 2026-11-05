import { join } from 'node:path';

/** Every invocation writes below this directory, and `clean` deletes it. */
export function runsDirectory(root: string) {
	return join(root, '.ascendo', 'runs');
}
