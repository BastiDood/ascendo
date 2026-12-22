import type { PluginScope } from '@ascendo/core/harness';

import { normalizeText } from './normalize.ts';

/** The marker of the copy of every plugin below the directory of the invocation. */
export const COPY_MARKER = '+plugins/';

/** A plugin of a session with the places where a session reaches its root. */
export interface RootedPlugin {
	readonly name: string;
	/** The POSIX path of the plugin root below the copy, `+plugins/`, such as `plugins/tracker`. */
	readonly copy: string;
	/** The listed files below the plugin root by their normalized paths. */
	readonly trie: PathTrie;
	/** Its scope with the roots besides the copy. */
	readonly scope: Pick<PluginScope, 'roots'>;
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

/** The followers of each normalized marker. */
export type Markers = ReadonlyMap<string, readonly Follower[]>;

/** Every loaded plugin: no plugin follows the marker, or a `..` after it can climb into any. */
interface Unexplained {
	readonly type: 'unexplained';
}

/** The files of a plugin that the text spells after its root, if any. */
interface Named {
	readonly type: 'named';
	readonly plugin: string;
	readonly files: readonly string[];
}

/** What one occurrence of a marker names. */
export type Mention = Unexplained | Named;

const UNEXPLAINED = { type: 'unexplained' } as const satisfies Unexplained;

/**
 * The markers of the calls and of the outputs. A call matches every root; an output matches only
 * the roots with a path and never a token that only a command spells.
 */
export function markersOf(plugins: readonly RootedPlugin[]) {
	const calls = new Map<string, Follower[]>();
	const outputs = new Map<string, Follower[]>();
	for (const { name, copy, trie, scope } of plugins) {
		const own = [
			{ root: { marker: COPY_MARKER, path: copy === '' ? '' : `${copy}/` }, token: false },
			...scope.roots.map(root => ({ root, token: root.path === '' })),
		];
		for (const { root, token } of own) {
			const marker = normalizeText(root.marker);
			if (marker === '') throw new Error(`A root of the plugin \`${name}\` has no marker.`);

			const path = normalizeText(root.path);
			const follower = { plugin: name, path, slash: !`${marker}${path}`.endsWith('/'), trie };
			calls.getOrInsertComputed(marker, () => []).push(follower);
			if (!token) outputs.getOrInsertComputed(marker, () => []).push(follower);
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

/** Each occurrence of each marker in the normalized text and what follows it. */
export function* mentionsIn(text: string, markers: Markers) {
	// A `..` at or after an occurrence can climb out of its root.
	const climb = text.lastIndexOf('..');
	for (const [marker, followers] of markers) {
		for (let at = text.indexOf(marker); at !== -1; at = text.indexOf(marker, at + 1)) {
			if (climb >= at) {
				yield UNEXPLAINED;
				continue;
			}

			const end = at + marker.length;
			const candidates = followers.filter(({ path }) => text.startsWith(path, end));
			for (const candidate of candidates) {
				const files = walkFiles(candidate, text, end + candidate.path.length);
				yield { type: 'named', plugin: candidate.plugin, files } satisfies Named;
			}

			if (candidates.length > 0) continue;

			const extended = extendedBy(followers, text, end).toArray();
			if (extended.length === 0) yield UNEXPLAINED;
			for (const plugin of extended) {
				yield { type: 'named', plugin, files: [] } satisfies Named;
			}
		}
	}
}

/**
 * Each plugin whose path extends a root that the text spells at `start` without its trailing `/`.
 * The text after the bare name can only extend the name of the directory, such as `tracker*` or
 * `tracker-v2`. A `..` after the marker already made every plugin whole.
 */
function extendedBy(followers: readonly Follower[], text: string, start: number) {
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
 * The files whose path the text spells from `start` and every file whose path extends one of them
 * as a glob or a brace expansion after a full file name reads it. Each file that the walk passes
 * extends the first one. The files below the first one are therefore all of them.
 */
function walkFiles({ slash, trie }: Follower, text: string, start: number) {
	if (slash && text.charAt(start) !== '/') return [];

	let node: PathTrie | undefined = trie;
	for (let index = slash ? start + 1 : start; typeof node !== 'undefined'; ++index) {
		if (node.files.length > 0) return filesBelow(node).toArray();
		node = node.children.get(text.charAt(index));
	}
	return [];
}

function* filesBelow({ files, children }: PathTrie): Generator<string> {
	yield* files;
	for (const child of children.values()) yield* filesBelow(child);
}
