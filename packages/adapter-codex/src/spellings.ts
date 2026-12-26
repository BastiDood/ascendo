import { pathToFileURL } from 'node:url';

/**
 * The spellings in which Codex writes a path besides the native one. The stored text already uses the
 * forward-slash spelling of every path as the native path.
 * - `url` is a `file:` URL.
 * - `json` is the path escaped for a JSON string. A rollout holds the arguments of each tool call as
 *   a JSON string, so a native Windows path there is escaped twice. On Linux and macOS it is the
 *   native path.
 */
export function spell(path: string) {
	const { href } = pathToFileURL(path);
	return { url: href, json: JSON.stringify(path).slice(1, -1) };
}
