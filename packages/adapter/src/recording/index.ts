import type { Aliases, PluginRoot, Spell } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

/** A directory that a stored session names and its aliases. */
export interface Location {
	readonly path: string;
	readonly aliases: Aliases;
}

/** The directories that a stored session names, which differ on every run and every machine. */
export interface Locations {
	/**
	 * The temporary directory of the invocation. A path below it that no other location covers, such
	 * as the directory that holds the plugin roots, keeps no name of this machine.
	 */
	readonly invocation: Location;
	readonly cwd: Location;
	/** The home of the session, which also holds the state of the harness unless `state` does. */
	readonly home: Location;
	/** Where the harness keeps its state, when that is outside the home, such as `CODEX_HOME` of `codex()`. */
	readonly state?: Location;
	/** The directory of each loaded plugin keyed by name. The baseline condition loads none. */
	readonly plugins: Readonly<Record<string, Location>>;
	/**
	 * The session ID, which every entry repeats. A recording replaces it, so that each resumed copy
	 * gets a new one and copies never collide. A cached attempt is never resumed. It therefore keeps
	 * the session ID.
	 */
	readonly session?: string;
}

const PREFIX = '{{ascendo:';
const ESCAPED_PREFIX = `${PREFIX}:`;

/** Stored evidence keeps literal placeholders as written. */
export function replaceLocations(text: string, locations: Locations) {
	const placeholders = placeholdersOf(locations);
	// A function call can carry JSON argument text inside a JSONL entry.
	for (const [placeholder, path] of entriesOf(locations)) {
		placeholders.getOrInsert(escapeJson(escapeJson(path)), placeholder);
	}
	return replaceAll(text, placeholders);
}

/** Escape literal prefixes in the same pass so the placeholders we insert stay unescaped. */
export function scrubRecording(text: string, locations: Locations) {
	const placeholders = placeholdersOf(locations);
	placeholders.set(PREFIX, ESCAPED_PREFIX);
	return replaceAll(text, placeholders);
}

/** The first spelling wins when an alias and a native path coincide. */
function placeholdersOf(locations: Locations) {
	const placeholders = new Map<string, string>();
	for (const [placeholder, path] of entriesOf(locations)) {
		for (const form of formsOf(path)) {
			placeholders.getOrInsert(form, placeholder);
		}
	}

	return placeholders;
}

/** Replaces each placeholder with the location of this run. The location keeps the spelling of the placeholder and is escaped for a JSON string. */
export function restore(text: string, locations: Locations) {
	const paths = new Map([[ESCAPED_PREFIX, PREFIX]]);
	for (const [placeholder, path] of entriesOf(locations)) {
		paths.set(placeholder, escapeJson(path));
	}
	return replaceAll(text, paths);
}

/** The next occurrence of a search string that no replacement has passed. */
interface Cursor {
	readonly search: string;
	readonly replacement: string;
	/** `Infinity` after the last occurrence. */
	position: number;
}

/** A longer search string wins at the same position, so that a path inside another path cannot split it. */
function replaceAll(text: string, replacements: ReadonlyMap<string, string>) {
	const cursors = cursorsOf(text, replacements);
	let result = '';
	let done = 0;
	let next = earliest(cursors);
	while (typeof next !== 'undefined') {
		const { search, replacement, position } = next;
		result += text.slice(done, position) + replacement;
		done = position + search.length;

		for (const cursor of cursors) {
			if (cursor.position < done) cursor.position = positionOf(text, cursor.search, done);
		}
		next = earliest(cursors);
	}

	return result + text.slice(done);
}

/** The cursor of each search string, the longest one first; an empty one finds nothing to replace. */
function cursorsOf(text: string, replacements: ReadonlyMap<string, string>) {
	const cursors: Cursor[] = [];
	for (const [search, replacement] of replacements) {
		if (search === '') continue;
		cursors.push({ search, replacement, position: positionOf(text, search, 0) });
	}
	return cursors.sort(({ search: { length: a } }, { search: { length: b } }) => b - a);
}

/** The first of the cursors that are at the lowest position; absent when every one is at its end. */
function earliest(cursors: readonly Cursor[]) {
	let first: Cursor | undefined;
	let lowest = Number.POSITIVE_INFINITY;
	for (const cursor of cursors) {
		if (cursor.position < lowest) {
			first = cursor;
			lowest = cursor.position;
		}
	}
	return first;
}

function positionOf(text: string, search: string, from: number) {
	const position = text.indexOf(search, from);
	return position === -1 ? Number.POSITIVE_INFINITY : position;
}

/** Each spelling of each location with its placeholder. Each plugin has its own placeholder with its name. */
function entriesOf({ invocation, cwd, home, state, plugins, session }: Locations) {
	const named: [string, Location][] = [
		['invocation', invocation],
		['cwd', cwd],
		['home', home],
		...Object.entries(plugins).map(
			([name, plugin]) => [`plugin:${name}`, plugin] satisfies [string, Location],
		),
	];
	if (typeof state !== 'undefined') named.push(['state', state]);

	const entries: [string, string][] = [];
	for (const [name, { path, aliases }] of named) {
		entries.push([`${PREFIX}${name}}}`, path]);
		for (const [kind, alias] of Object.entries(aliases)) {
			entries.push([`${PREFIX}${name}:${kind}}}`, alias]);
		}
	}

	if (typeof session !== 'undefined') entries.push([`${PREFIX}session}}`, session]);
	return entries;
}

/** The spellings of a path in a JSONL transcript: native and POSIX separators, escaped or not. */
function formsOf(path: string) {
	const posix = path.replaceAll('\\', '/');
	return [escapeJson(path), path, escapeJson(posix), posix];
}

function escapeJson(text: string) {
	return JSON.stringify(text).slice(1, -1);
}

interface LocationPaths {
	/** The temporary directory of the invocation, which holds every other location but the session ID. */
	readonly invocation: string;
	readonly cwd: string;
	readonly home: string;
	/** Where the harness keeps its state, when that is outside `home`. */
	readonly state?: string;
	readonly session?: string;
}

/** The locations with the aliases that `spell` gives each one. */
export function locationsOf(
	{ invocation, cwd, home, state, session }: LocationPaths,
	plugins: readonly PluginRoot[],
	spell: Spell,
) {
	const locations: Writable<Locations> = {
		invocation: locate(invocation, spell),
		cwd: locate(cwd, spell),
		home: locate(home, spell),
		plugins: Object.fromEntries(plugins.map(({ name, root }) => [name, locate(root, spell)])),
	};
	if (typeof state !== 'undefined') locations.state = locate(state, spell);
	if (typeof session !== 'undefined') locations.session = session;
	return locations;
}

function locate(path: string, spell: Spell) {
	return { path, aliases: spell(path) } satisfies Location;
}
