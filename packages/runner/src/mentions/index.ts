import { posix } from 'node:path';

import type { Root } from '@ascendo/core/harness';
import decodeUriComponent from 'decode-uri-component';
import type { NonEmptyTuple } from 'type-fest';

import { normalizeText } from './normalize.ts';
import { endsPath, straysAt } from './stray.ts';

export { normalizeText };

/** The marker of the copy of every plugin below the directory of the invocation. */
export const COPY_MARKER = '+plugins/';

/** A plugin with the places where a text can reach its root. */
export interface RootedPlugin {
	readonly name: string;
	readonly roots: readonly Root[];
	/** The listed files below the plugin root by their normalized paths. */
	readonly trie: PathTrie;
}

/** The normalized relative paths of the files of a plugin, one UTF-16 code unit per edge. */
export interface PathTrie {
	readonly children: Map<string, PathTrie>;
	/** The files whose normalized path ends here. Two files can differ only in letter case. */
	readonly files: string[];
}

/** A plugin whose root a marker can precede. */
interface Follower {
	readonly plugin: string;
	/** The normalized text between the marker and the path of a file. It ends with `/` unless the marker does. */
	readonly path: string;
	/** The marker is a variable of a shell. It can stand for the directory of a skill instead. */
	readonly token: boolean;
	readonly trie: PathTrie;
}

/** A file that a shell runs by its bare name. */
export interface Program {
	readonly plugin: string;
	readonly path: string;
	/** Its normalized name without its extension. Windows runs `orders.cmd` as `orders`. */
	readonly stem: string;
}

/** The followers of each normalized marker. */
export type Markers = ReadonlyMap<string, readonly Follower[]>;

/** Every loaded plugin: a `..` after the marker can climb into any. */
interface Unexplained {
	readonly type: 'unexplained';
}

/** A plugin with files below the place where the text stops, such as a directory, a glob, or a variable. */
interface Unnamed {
	readonly type: 'unnamed';
	readonly plugin: string;
}

/** A plugin for which the text goes on to a path that no file has, such as one that an agent guessed. */
interface Strayed {
	readonly type: 'strayed';
	readonly plugin: string;
}

/** The files of a plugin that the text spells after its root. */
interface Named {
	readonly type: 'named';
	readonly plugin: string;
	/** Every file whose path starts with the first one that the text spells. A glob can follow its name. */
	readonly files: NonEmptyTuple<string>;
	/** The files at the longest path that the text spells. Empty for a program that it gives by its bare name. */
	readonly spelled: readonly string[];
}

/** The files that a text spells although a `..` after them makes every plugin whole. */
interface Spelled {
	readonly type: 'spelled';
	readonly plugin: string;
	readonly spelled: readonly string[];
}

/** What one occurrence of a marker names. */
export type Mention = Unexplained | Unnamed | Strayed | Named | Spelled;

const UNEXPLAINED = { type: 'unexplained' } as const satisfies Unexplained;

/** What a call can name. */
export interface CallNames {
	readonly markers: Markers;
	readonly programs: readonly Program[];
}

/** The root of a copy. A plugin at the root of its marketplace has an empty path. It is no token. */
export function copyRoot(copy: string) {
	return { marker: COPY_MARKER, path: copy === '' ? '' : `${copy}/` } satisfies Root;
}

export function programOf(plugin: string, path: string) {
	const stem = posix.basename(path, posix.extname(path));
	return { plugin, path, stem: normalizeText(stem) } satisfies Program;
}

/**
 * The markers of the calls and of the outputs. A call matches every root; an output matches only
 * the roots with a path and never a token that only a command spells.
 */
export function markersOf(plugins: Iterable<RootedPlugin>) {
	const calls = new Map<string, Follower[]>();
	const outputs = new Map<string, Follower[]>();
	for (const { name, trie, roots } of plugins) {
		for (const root of roots) {
			const marker = normalizeText(root.marker);
			if (marker === '') throw new Error(`A root of the plugin \`${name}\` has no marker.`);

			const below = normalizeText(root.path);
			const path = `${marker}${below}`.endsWith('/') ? below : `${below}/`;
			const token = root.path === '' && root.marker !== COPY_MARKER;
			const follower = { plugin: name, path, token, trie };
			calls.getOrInsertComputed(marker, () => []).push(follower);
			// Only a command spells a token.
			if (token) continue;
			outputs.getOrInsertComputed(marker, () => []).push(follower);
		}
	}
	return { calls: calls satisfies Markers, outputs: outputs satisfies Markers };
}

/** The trie of the POSIX paths of `files` below the plugin root. A copy of a plugin builds it once. */
export function pathTrieOf(files: Iterable<string>) {
	const root = emptyNode();
	for (const file of files) {
		const path = normalizeText(file);
		let node = root;
		for (let index = 0; index < path.length; ++index) {
			node = node.children.getOrInsertComputed(path.charAt(index), emptyNode);
		}
		node.files.push(file);
	}
	return root;
}

function emptyNode() {
	const files: string[] = [];
	return { children: new Map<string, PathTrie>(), files } satisfies PathTrie;
}

/** A mention and the text of the call that holds it. */
interface CallMention {
	readonly mention: Mention;
	readonly text: string;
}

/**
 * What the texts of one call name. A `..` after a `cd` into a root climbs from it. One text can also
 * climb from the root that another text names, such as a glob beside its directory. A program counts
 * wherever a text spells its name. No one interprets the command around it.
 */
export function* mentionsInCall(
	texts: Iterable<string>,
	{ markers, programs }: CallNames,
	restore = (text: string) => text,
) {
	let climbs = false;
	let rooted: string | undefined;
	for (const text of texts) {
		const restored = restore(text);
		let marked = false;
		for (const mention of mentionsOf(restored, markers)) {
			marked = true;
			yield { mention, text } satisfies CallMention;
		}

		if (marked) rooted ??= text;
		else climbs ||= lastClimb(text) !== -1;

		if (programs.length === 0) continue;

		const normalized = normalizeText(restored);
		for (const { plugin, path, stem } of programs) {
			if (!normalized.includes(stem)) continue;

			const mention = { type: 'named', plugin, files: [path], spelled: [] } satisfies Named;
			yield { mention, text } satisfies CallMention;
		}
	}

	if (climbs && typeof rooted !== 'undefined') {
		yield { mention: UNEXPLAINED, text: rooted } satisfies CallMention;
	}
}

/**
 * The mentions in the text and in a second copy with every `%XX` escape decoded as in a `file:` URL.
 * The built-in `decodeURIComponent` would throw for a `%` that starts no escape.
 */
export function* mentionsOf(text: string, markers: Markers) {
	yield* mentionsIn(text, markers);
	if (!text.includes('%')) return;

	const decoded = decodeUriComponent(text);
	if (decoded !== text) yield* mentionsIn(decoded, markers);
}

/**
 * Each occurrence of each marker in the text and what follows it. The text spells a path until it leaves the
 * paths of a plugin. It names the files that it passed. Otherwise, it can still reach the files below the place
 * where it left. A path that strays from there reaches none.
 */
function* mentionsIn(raw: string, markers: Markers) {
	const text = normalizeText(raw);
	const escapes = raw.includes('\\');
	// A `..` at or after an occurrence can climb out of its root.
	const climb = lastClimb(text);
	for (const [marker, followers] of markers) {
		for (let at = text.indexOf(marker); at !== -1; at = text.indexOf(marker, at + 1)) {
			const climbs = climb >= at;
			if (climbs) yield UNEXPLAINED;

			const walks = followers.map(follower => walk(follower, text, at + marker.length));
			const isNamed = walks.some(({ root }) => root === 'spelled');
			for (const { plugin, token, root, left, passed } of walks) {
				if (typeof passed !== 'undefined') {
					yield climbs
						? ({ type: 'spelled', plugin, spelled: passed.spelled } satisfies Spelled)
						: ({ type: 'named', plugin, ...passed } satisfies Named);
				} else if (!climbs) {
					yield !token &&
					straysAt(text, left, { elsewhere: isNamed && root === 'missed', escapes })
						? ({ type: 'strayed', plugin } satisfies Strayed)
						: ({ type: 'unnamed', plugin } satisfies Unnamed);
				}
			}
		}
	}
}

/** How far the text spells the path of a file of one plugin. */
interface Walk extends Pick<Follower, 'plugin' | 'token'> {
	/**
	 * Whether the text spells the whole path of the root. A root right at the marker has none to spell. Its
	 * files can include those of any other plugin.
	 */
	readonly root: 'spelled' | 'missed' | 'marker';
	/** The place of the first character that no path of the plugin has there. */
	readonly left: number;
	/** Absent when the text spells no file. */
	readonly passed?: Pick<Named, 'files' | 'spelled'>;
}

/**
 * Follows the text from `start` along the root and the files of a plugin. It collects the first file that it
 * passes and every file whose path extends that one as a glob or a brace expansion after a full file name
 * reads it. Each file that the walk passes extends the first one. The files below it are therefore all.
 */
function walk({ plugin, token, path, trie }: Follower, text: string, start: number): Walk {
	let left = start;
	for (let index = 0; index < path.length; ++index, ++left) {
		if (path.charAt(index) === text.charAt(left)) continue;

		// The text can name the directory without its separator.
		const isSpelled = index > 0 && index === path.length - 1 && endsPath(text, left);
		return { plugin, token, root: isSpelled ? 'spelled' : 'missed', left };
	}

	let passed: Walk['passed'];
	let node = trie;
	while (true) {
		const { files: spelled, children } = node;
		const [first] = spelled;
		if (typeof first !== 'undefined') {
			const files = passed?.files ?? ([first, ...filesBelow(node).drop(1)] as const);
			passed = { files, spelled };
		}

		const next = children.get(text.charAt(left));
		if (typeof next === 'undefined') {
			const root = path === '' ? 'marker' : 'spelled';
			const walked = { plugin, token, root, left } as const;
			return typeof passed === 'undefined' ? walked : { ...walked, passed };
		}
		node = next;
		++left;
	}
}

/** Each file with the other files whose normalized path starts with its own. A glob after its name reads them. */
export function* extensionsIn(node: PathTrie): Generator<readonly [string, readonly string[]]> {
	const { files, children } = node;
	if (files.length > 0) {
		const below = filesBelow(node).toArray();
		if (below.length > 1) {
			for (const file of files) yield [file, below.filter(other => other !== file)];
		}
	}
	for (const child of children.values()) yield* extensionsIn(child);
}

function* filesBelow({ files, children }: PathTrie): Generator<string> {
	yield* files;
	for (const child of children.values()) yield* filesBelow(child);
}

/**
 * The place of the last `..` in the text or -1. Three dots or more are an ellipsis, such as the spread of
 * JavaScript. No file system climbs through them.
 */
function lastClimb(text: string) {
	for (let at = text.lastIndexOf('..'); at !== -1; at = text.lastIndexOf('..', at - 1)) {
		if (text.charAt(at - 1) !== '.' && text.charAt(at + 2) !== '.') return at;
		if (at === 0) break;
	}
	return -1;
}
