import { join } from 'node:path';

/** The finished attempts, which later invocations reuse. */
export function cacheDirectory(root: string) {
	return join(artifactsDirectory(root), 'cache');
}

/** One suite report for each invocation. */
export function reportsDirectory(root: string) {
	return join(artifactsDirectory(root), 'reports');
}

/** Every invocation writes below this directory, and `clean` deletes it except the generated types. */
function artifactsDirectory(root: string) {
	return join(root, '.ascendo');
}
