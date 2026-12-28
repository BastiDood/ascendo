import { dirname } from 'node:path';

import type { Aliases, PluginRoot, Spell } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { CREDENTIAL } from '#redact.ts';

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
	/** The directory of the harness state outside the home, such as `CODEX_HOME` of `codex()`. */
	readonly state?: Location;
	/** The directory of each loaded plugin keyed by name. The baseline condition loads none. */
	readonly plugins: Readonly<Record<string, Location>>;
}

/**
 * The directories of the user that a session should never name. One can still reach its output, such as
 * the temp folder of a user on Windows.
 */
export interface Machine {
	/** The home of the user. */
	readonly host: string;
	readonly project: string;
	readonly spell: Spell;
}

/**
 * Replaces directories in a text. Every writer of the Store hides those of the session and of the user
 * behind placeholders. Every reader puts those of its own user back.
 */
export type PathMap = (text: string) => string;

type MachineName = (typeof MACHINE)[number];
const MACHINE = ['project', 'host'] as const;

const PREFIX = '{{ascendo:';
/** Stands for a prefix that the text itself spells. No placeholder of Ascendo starts with it. */
const ESCAPED_PREFIX = `${PREFIX}:`;

/** Puts a placeholder in the place of each location. */
export class HiddenLocations {
	readonly #searches: readonly Search[];
	/** Also escapes each prefix that a text spells. */
	readonly #escaping: readonly Search[];

	constructor(locations: Locations, machine: Machine) {
		this.#searches = searchesOf(locations, machine);
		this.#escaping = [
			...this.#searches,
			// The harness puts this placeholder into its own log. It wins over the prefix that it starts with.
			{ search: CREDENTIAL, replacement: CREDENTIAL },
			{ search: PREFIX, replacement: ESCAPED_PREFIX },
		];
	}

	/**
	 * For a text as the session wrote it. A reader would otherwise take a prefix in it for a placeholder of
	 * Ascendo. Use it once for each text.
	 */
	readonly encode = (text: string) => replaceAll(text, this.#escaping);
	/** For an encoded text that still spells a location, such as a path within an escaped string. */
	readonly replace = (text: string) => replaceAll(text, this.#searches);
}

/** Gives back each prefix that the text itself spelled. Every placeholder of Ascendo must be resolved before. */
export function unescapePrefixes(text: string) {
	return text.replaceAll(ESCAPED_PREFIX, PREFIX);
}

function searchesOf(locations: Locations, machine: Machine) {
	const placeholders = placeholdersOf(locations);
	// A function call can carry JSON argument text inside a JSONL entry.
	for (const [placeholder, path] of entriesOf(locations)) {
		placeholders.getOrInsert(escapeJson(escapeJson(path)), placeholder);
	}

	for (const name of MACHINE) {
		// The root of a file system is a part of every path.
		if (dirname(machine[name]) === machine[name]) continue;
		for (const { placeholder, search } of machineForms(name, machine)) {
			placeholders.getOrInsert(search, placeholder);
		}
	}

	return longestFirst(placeholders);
}

/**
 * Gives stored JSON the directories of the user who reads it. Each spelling comes back as it was. The
 * directories of the session keep their placeholders. They no longer exist.
 */
export function restoringMachine(machine: Machine) {
	const paths = new Map<string, string>();
	for (const name of MACHINE) {
		for (const { placeholder, json } of machineForms(name, machine)) {
			paths.getOrInsert(placeholder, json);
		}
	}

	const searches = longestFirst(paths);
	return (text: string) => (text.includes(PREFIX) ? replaceAll(text, searches) : text);
}

/** Puts the path of each plugin in the place of its placeholder. A missing name leaves the placeholder. */
export function restoringPlugins(paths: ReadonlyMap<string, string>) {
	const open = `${PREFIX}plugin:`;
	return (text: string) => {
		let result = '';
		let done = 0;
		for (let at = text.indexOf(open); at !== -1; at = text.indexOf(open, at + 1)) {
			const start = at + open.length;
			const end = text.indexOf('}}', start);
			if (end === -1) break;

			// The kind of a spelling can follow the name.
			const kind = text.indexOf(':', start);
			const name = text.slice(start, kind !== -1 && kind < end ? kind : end);
			const path = paths.get(name);
			if (typeof path === 'undefined') continue;

			result += text.slice(done, at) + path;
			done = end + '}}'.length;
		}
		return result + text.slice(done);
	};
}

/** A read names its file with forward slashes on every system. */
export function posixPlaceholder(path: string) {
	for (const name of MACHINE) {
		const native = `${PREFIX}${name}}}`;
		if (path.startsWith(native)) return `${PREFIX}${name}:posix}}${path.slice(native.length)}`;
	}
	return path;
}

/** One spelling of a directory in a JSON text. */
interface MachineForm {
	readonly placeholder: string;
	readonly search: string;
	/** The spelling inside a JSON string. */
	readonly json: string;
}

/** An earlier form wins when two forms coincide, such as every form of a POSIX path. */
function* machineForms(name: MachineName, { spell, [name]: path }: Machine) {
	const json = escapeJson(path);
	const native = `${PREFIX}${name}}}`;
	yield { placeholder: native, search: json, json } satisfies MachineForm;
	// A cause is plain text when the Store scrubs it.
	yield { placeholder: native, search: path, json } satisfies MachineForm;

	const posix = path.replaceAll('\\', '/');
	yield {
		placeholder: `${PREFIX}${name}:posix}}`,
		search: posix,
		json: posix,
	} satisfies MachineForm;
	// A tool call can carry JSON text inside a JSON string.
	const nested = escapeJson(json);
	yield {
		placeholder: `${PREFIX}${name}:nested}}`,
		search: nested,
		json: nested,
	} satisfies MachineForm;
	for (const [kind, alias] of Object.entries(spell(path))) {
		const escaped = escapeJson(alias);
		yield {
			placeholder: `${PREFIX}${name}:${kind}}}`,
			search: escaped,
			json: escaped,
		} satisfies MachineForm;
	}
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

interface Search {
	readonly search: string;
	readonly replacement: string;
}

/** The next occurrence of a search string that no replacement has passed. */
interface Cursor extends Search {
	/** `Infinity` after the last occurrence. */
	position: number;
}

/** A longer search string wins at the same position so that a path inside another path cannot split it. */
function replaceAll(text: string, searches: readonly Search[]) {
	const cursors = cursorsOf(text, searches);
	if (cursors.length === 0) return text;

	let result = '';
	let done = 0;
	while (true) {
		const next = earliest(cursors);
		if (typeof next === 'undefined') break;

		const { search, replacement, position } = next;
		result += text.slice(done, position) + replacement;
		done = position + search.length;

		for (const cursor of cursors) {
			if (cursor.position < done) cursor.position = positionOf(text, cursor.search, done);
		}
	}

	return result + text.slice(done);
}

/** An empty search string finds nothing to replace. */
function longestFirst(replacements: ReadonlyMap<string, string>) {
	return replacements
		.entries()
		.filter(([search]) => search !== '')
		.map(([search, replacement]) => ({ search, replacement }) satisfies Search)
		.toArray()
		.sort(({ search: { length: a } }, { search: { length: b } }) => b - a);
}

/** The cursor of each search string that the text holds. Most lines hold none. */
function cursorsOf(text: string, searches: Iterable<Search>) {
	const cursors: Cursor[] = [];
	for (const { search, replacement } of searches) {
		const position = text.indexOf(search);
		if (position !== -1) cursors.push({ search, replacement, position });
	}
	return cursors;
}

/** The first of the cursors that are at the lowest position; absent when every one is at its end. */
function earliest(cursors: Iterable<Cursor>) {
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
function entriesOf({ invocation, cwd, home, state, plugins }: Locations) {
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
	/** The temporary directory of the invocation, which holds every other location. */
	readonly invocation: string;
	readonly cwd: string;
	readonly home: string;
	/** The directory of the harness state outside `home`. */
	readonly state?: string;
}

/** The locations with the aliases that `spell` gives each one. */
export function locationsOf(
	{ invocation, cwd, home, state }: LocationPaths,
	spell: Spell,
	plugins: Iterable<PluginRoot>,
) {
	const locations: Writable<Locations> = {
		invocation: locate(invocation, spell),
		cwd: locate(cwd, spell),
		home: locate(home, spell),
		plugins: Object.fromEntries(
			Iterator.from(plugins).map(({ name, root }) => [name, locate(root, spell)]),
		),
	};
	if (typeof state !== 'undefined') locations.state = locate(state, spell);
	return locations;
}

function locate(path: string, spell: Spell) {
	return { path, aliases: spell(path) } satisfies Location;
}
