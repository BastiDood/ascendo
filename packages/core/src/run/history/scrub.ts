/** The directories that a recorded session names, which differ on every run and every machine. */
export interface Locations {
	readonly cwd: string;
	/** The `CLAUDE_CONFIG_DIR` of the session. */
	readonly config: string;
	/** The baseline arm loads no plugin, so its sessions never name one. */
	readonly plugin?: string;
	/** The session ID, which every entry repeats; a resumed copy gets a new one, so that copies never collide. */
	readonly session: string;
}

/**
 * Replaces each location in a session transcript with its placeholder, so that the recording is
 * portable. One pass replaces every location, so that a placeholder is never scanned again.
 */
export function scrub(text: string, locations: Locations) {
	const placeholders = new Map(
		entriesOf(locations).flatMap(([key, path]) =>
			formsOf(path).map(form => [form, placeholderOf(key)] as const),
		),
	);
	return replaceAll(text, placeholders);
}

/** Replaces each placeholder with the location of this run, escaped for a JSON string. */
export function restore(text: string, locations: Locations) {
	const paths = new Map(
		entriesOf(locations).map(([key, path]) => [placeholderOf(key), escapeJson(path)]),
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

function entriesOf({ cwd, config, plugin, session }: Locations) {
	const entries: [keyof Locations, string][] = [
		['cwd', cwd],
		['config', config],
		['session', session],
	];
	if (typeof plugin !== 'undefined') entries.push(['plugin', plugin]);
	return entries;
}

function placeholderOf(key: keyof Locations) {
	switch (key) {
		case 'cwd':
			return '{{ascendo:cwd}}';
		case 'config':
			return '{{ascendo:config}}';
		case 'plugin':
			return '{{ascendo:plugin}}';
		case 'session':
			return '{{ascendo:session}}';
	}
}

/** The spellings of a path in a JSONL transcript: native and POSIX separators, escaped or not. */
function formsOf(path: string) {
	const posix = path.replaceAll('\\', '/');
	return new Set([escapeJson(path), path, escapeJson(posix), posix]).values().toArray();
}

function escapeJson(text: string) {
	return JSON.stringify(text).slice(1, -1);
}
