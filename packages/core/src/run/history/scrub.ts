/** The directories that a stored session names, which differ on every run and every machine. */
export interface Locations {
	readonly cwd: string;
	/** The `CLAUDE_CONFIG_DIR` of the session. */
	readonly config: string;
	/** The directory of each loaded plugin, by name; the baseline arm loads none. */
	readonly plugins: Readonly<Record<string, string>>;
	/**
	 * The session ID, which every entry repeats. A recording replaces it, so that each resumed copy
	 * gets a new one and copies never collide; a cached attempt is never resumed, so it keeps it.
	 */
	readonly session?: string;
}

/**
 * Replaces each location in a session transcript with its placeholder, so that the recording is
 * portable. One pass replaces every location, so that a placeholder is never scanned again.
 */
export function scrub(text: string, locations: Locations) {
	const placeholders = new Map(
		entriesOf(locations).flatMap(([placeholder, path]) =>
			formsOf(path).map(form => [form, placeholder] as const),
		),
	);
	return replaceAll(text, placeholders);
}

/** Replaces each placeholder with the location of this run, escaped for a JSON string. */
export function restore(text: string, locations: Locations) {
	const paths = new Map(
		entriesOf(locations).map(([placeholder, path]) => [placeholder, escapeJson(path)]),
	);
	return replaceAll(text, paths);
}

/** A longer search string wins at the same position, so that a path inside another path cannot split it. */
function replaceAll(text: string, replacements: ReadonlyMap<string, string>) {
	const searches = replacements
		.keys()
		.filter(search => search !== '')
		.toArray();
	if (searches.length === 0) return text;

	searches.sort(({ length: a }, { length: b }) => b - a);
	const pattern = new RegExp(searches.map(search => RegExp.escape(search)).join('|'), 'gu');
	return text.replaceAll(pattern, found => replacements.get(found) ?? found);
}

/** Each location with its placeholder; each plugin has its own, by name. */
function entriesOf({ cwd, config, plugins, session }: Locations) {
	const entries: [string, string][] = [
		['{{ascendo:cwd}}', cwd],
		['{{ascendo:config}}', config],
		...Object.entries(plugins).map(
			([name, root]) => [`{{ascendo:plugin:${name}}}`, root] satisfies [string, string],
		),
	];
	if (typeof session !== 'undefined') entries.push(['{{ascendo:session}}', session]);
	return entries;
}

/** The spellings of a path in a JSONL transcript: native and POSIX separators, escaped or not. */
function formsOf(path: string) {
	const posix = path.replaceAll('\\', '/');
	return new Set([escapeJson(path), path, escapeJson(posix), posix]).values().toArray();
}

function escapeJson(text: string) {
	return JSON.stringify(text).slice(1, -1);
}
