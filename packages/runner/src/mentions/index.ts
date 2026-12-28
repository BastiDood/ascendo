import { posix } from 'node:path';

import type { Root } from '@ascendo/core/harness';
import decodeUriComponent from 'decode-uri-component';
import type { NonEmptyTuple } from 'type-fest';

import { normalizeText } from './normalize.ts';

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
	/** The normalized path of the plugin root after the marker; empty for a token. */
	readonly path: string;
	/** The root does not end with `/`. The path of a file thus starts with one. */
	readonly slash: boolean;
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

/** Every loaded plugin: no plugin follows the marker, or a `..` after it can climb into any. */
interface Unexplained {
	readonly type: 'unexplained';
}

/** A plugin whose root the text spells without a file after it, such as a directory, a glob, or a variable. */
interface Unnamed {
	readonly type: 'unnamed';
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
export type Mention = Unexplained | Unnamed | Named | Spelled;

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

			const path = normalizeText(root.path);
			const follower = { plugin: name, path, slash: !`${marker}${path}`.endsWith('/'), trie };
			calls.getOrInsertComputed(marker, () => []).push(follower);
			// Only a command spells a token.
			if (root.path === '' && root.marker !== COPY_MARKER) continue;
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
	yield* mentionsIn(normalizeText(text), markers);
	if (!text.includes('%')) return;

	const decoded = decodeUriComponent(text);
	if (decoded !== text) yield* mentionsIn(normalizeText(decoded), markers);
}

/** Each occurrence of each marker in the normalized text and what follows it. */
function* mentionsIn(text: string, markers: Markers) {
	// A `..` at or after an occurrence can climb out of its root.
	const climb = lastClimb(text);
	for (const [marker, followers] of markers) {
		for (let at = text.indexOf(marker); at !== -1; at = text.indexOf(marker, at + 1)) {
			const end = at + marker.length;
			const candidates = followers.filter(({ path }) => text.startsWith(path, end));

			if (climb >= at) {
				yield UNEXPLAINED;
				for (const candidate of candidates) {
					const walked = walkFiles(candidate, text, end + candidate.path.length);
					if (typeof walked === 'undefined') continue;

					const { plugin } = candidate;
					yield { type: 'spelled', plugin, spelled: walked.spelled } satisfies Spelled;
				}
				continue;
			}

			for (const candidate of candidates) {
				const walked = walkFiles(candidate, text, end + candidate.path.length);
				const { plugin } = candidate;
				yield typeof walked === 'undefined'
					? ({ type: 'unnamed', plugin } satisfies Unnamed)
					: ({ type: 'named', plugin, ...walked } satisfies Named);
			}

			if (candidates.length > 0) continue;

			const extended = extendedBy(text, end, followers).toArray();
			if (extended.length === 0) yield UNEXPLAINED;
			for (const plugin of extended) {
				yield { type: 'unnamed', plugin } satisfies Unnamed;
			}
		}
	}
}

/**
 * The files whose path the text spells from `start` and every file whose path extends one of them
 * as a glob or a brace expansion after a full file name reads it. Each file that the walk passes
 * extends the first one. The files below the first one are therefore all of them. Absent when the
 * text spells no file.
 */
function walkFiles({ slash, trie }: Pick<Follower, 'slash' | 'trie'>, text: string, start: number) {
	if (slash && text.charAt(start) !== '/') return;

	let walked: Pick<Named, 'files' | 'spelled'> | undefined;
	let node: PathTrie | undefined = trie;
	for (let index = slash ? start + 1 : start; typeof node !== 'undefined'; ++index) {
		const { files: spelled, children }: PathTrie = node;
		const [first] = spelled;
		if (typeof first !== 'undefined') {
			const files = walked?.files ?? ([first, ...filesBelow(node).drop(1)] as const);
			walked = { files, spelled };
		}
		node = children.get(text.charAt(index));
	}
	return walked;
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
 * Each plugin whose path extends a root that the text spells at `start` without its trailing `/`.
 * The text after the bare name can only extend the name of the directory, such as `tracker*` or
 * `tracker-v2`. A `..` after the marker already made every plugin whole.
 */
function extendedBy(text: string, start: number, followers: readonly Follower[]) {
	const names = followers.reduce<string[]>((bares, { path }) => {
		const bare = path.slice(0, -1);
		if (path.endsWith('/') && text.startsWith(bare, start)) bares.push(bare);
		return bares;
	}, []);
	return followers
		.values()
		.filter(({ path }) => names.some(name => path.startsWith(name)))
		.map(({ plugin }) => plugin);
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
