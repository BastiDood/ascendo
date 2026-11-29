/**
 * The other spellings in which the programs of a session write a directory, by kind, such as the
 * form of a shell. The harness gives every path the same kinds on every system, so that a
 * recording from one system restores on another.
 */
export type Aliases = Readonly<Record<string, string>>;

/** A directory that a stored session names, with its aliases. */
export interface Location {
	readonly path: string;
	readonly aliases: Aliases;
}

/** The directories that a stored session names, which differ on every run and every machine. */
export interface Locations {
	readonly cwd: Location;
	/** The `CLAUDE_CONFIG_DIR` of the session. */
	readonly config: Location;
	/** The home of the session: `HOME` and `USERPROFILE`. */
	readonly home: Location;
	/** The directory of each loaded plugin, by name; the baseline arm loads none. */
	readonly plugins: Readonly<Record<string, Location>>;
	/**
	 * The session ID, which every entry repeats. A recording replaces it, so that each resumed copy
	 * gets a new one and copies never collide; a cached attempt is never resumed, so it keeps it.
	 */
	readonly session?: string;
}

/**
 * Replaces each location in a session transcript with its placeholder, so that the recording is
 * portable. One pass replaces every location, so that a placeholder is never scanned again. Where
 * two spellings write the same text, the first one names it, so that the native path wins.
 */
export function scrub(text: string, locations: Locations) {
	const placeholders = new Map<string, string>();
	for (const [placeholder, path] of entriesOf(locations)) {
		for (const form of formsOf(path)) {
			if (!placeholders.has(form)) placeholders.set(form, placeholder);
		}
	}
	return replaceAll(text, placeholders);
}

/** Replaces each placeholder with the location of this run, in the same spelling, escaped for a JSON string. */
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

/** Each spelling of each location with its placeholder; each plugin has its own, by name. */
function entriesOf({ cwd, config, home, plugins, session }: Locations) {
	const named: [string, Location][] = [
		['cwd', cwd],
		['config', config],
		['home', home],
		...Object.entries(plugins).map(
			([name, plugin]) => [`plugin:${name}`, plugin] satisfies [string, Location],
		),
	];
	const entries: [string, string][] = [];
	for (const [name, { path, aliases }] of named) {
		entries.push([`{{ascendo:${name}}}`, path]);
		for (const [kind, alias] of Object.entries(aliases)) {
			entries.push([`{{ascendo:${name}:${kind}}}`, alias]);
		}
	}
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
