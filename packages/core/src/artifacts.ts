import { join } from 'node:path';

/** The finished attempts, which later invocations reuse and a team can commit. */
export function cacheDirectory(root: string) {
	return join(artifactsDirectory(root), 'cache');
}

/**
 * The raw SDK stream of each session, kept on this machine only: it names local paths, local
 * settings, and the usage of the account, which the SDK decides and can extend.
 */
export function logsDirectory(root: string) {
	return join(artifactsDirectory(root), 'logs');
}

/** One suite report for each invocation. */
export function reportsDirectory(root: string) {
	return join(artifactsDirectory(root), 'reports');
}

/** Every invocation writes below this directory, and `clean` deletes it except the generated types. */
function artifactsDirectory(root: string) {
	return join(root, '.ascendo');
}
