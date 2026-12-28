import { isUtf8 } from 'node:buffer';

import { isInert, splitFrontMatter } from '@ascendo/adapter/plugin';
import type {
	Excerpt,
	ExcerptId,
	ExcerptKey,
	ExcerptPart,
	InvocableKind,
	PluginFiles,
	PluginScope,
	Root,
} from '@ascendo/core/harness';
import { ascending } from 'd3-array';
import type { JsonObject, UnknownRecord, Writable } from 'type-fest';

import { digestEntries, digestOpen, digestValue, hashFile } from '#digest.ts';
import { extensionsIn, pathTrieOf } from '#mentions/index.ts';
import type { ResolvedScope } from '#plugins/reads/index.ts';

import type { Dependencies, DependencyIds } from './dependencies.ts';
import { hashListed, withoutMetadata } from './metadata.ts';

export { dependenciesOf, filesAmong, filesOf, locationOf, readsOf } from './dependencies.ts';
export type { FilePattern } from './dependencies.ts';
export type { Dependencies };

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

/** The plugin scope that a harness gives a plugin breaks the rules of the contract. Such a scope is a bug of the adapter. */
export function checkScope(
	harness: string,
	{ name, files }: Pick<PluginFiles, 'name' | 'files'>,
	{ excerpts }: Pick<PluginScope, 'excerpts'>,
) {
	const claimed = new Map<string, Set<ExcerptPart>>();
	// The `Skill` tool and the `Agent` tool look up their names apart. A skill and an agent can share one.
	const named = new Set<`${InvocableKind}:${string}`>();
	const invoked = new Set<ExcerptKey>();
	for (const { path, part, activation } of excerpts) {
		if (!files.has(path)) throw fail(`has an excerpt of ${path}, which is no listed file.`);
		if (part !== 'file' && !isInert(path)) {
			throw fail(`splits ${path}, which is no Markdown file.`);
		}

		const parts = claimed.getOrInsertComputed(path, () => new Set<ExcerptPart>());
		const other = parts.values().find(kind => overlaps(kind, part));
		if (typeof other !== 'undefined') {
			throw fail(`gives the ${part} of ${path} an excerpt beside its ${other}.`);
		}

		parts.add(part);

		if (typeof activation === 'undefined') continue;

		const { kind, names } = activation;
		invoked.add(`${part}:${path}`);
		for (const own of names) {
			const key = `${kind}:${own}` as const;
			if (named.has(key)) throw fail(`gives two ${kind} excerpts the name ${own}.`);
			named.add(key);
		}
	}

	for (const { path, part, activation } of excerpts) {
		const unknown = activation?.includes.find(key => !invoked.has(key));
		if (typeof unknown !== 'undefined') {
			throw fail(
				`has the ${part} of ${path} include ${unknown}, which the harness never loads.`,
			);
		}
	}

	function fail(problem: string) {
		return new Error(
			`The plugin scope of the harness \`${harness}\` for plugin \`${name}\` ${problem}`,
		);
	}
}

/** A whole file overlaps each of its halves. */
function overlaps(a: ExcerptPart, b: ExcerptPart) {
	return a === b || a === 'file' || b === 'file';
}

/** The digests of a plugin under its plugin scope for one harness, which the keys and the stored observations cover. */
export interface PluginDigests {
	/** The files and the entry as the copy has them. */
	readonly full: string;
	/** What every session depends on before execution spreads over its set. */
	readonly surface: string;
	readonly scope: string;
	/** The plugin is opaque. */
	readonly opaque: boolean;
	/** The digest of each on-demand excerpt by its ID. */
	readonly dependencies: ReadonlyMap<ExcerptId, string>;
}

/** The snapshot of a plugin with the hash of each file. No scope changes them. Every harness thus shares them. */
export interface HashedFiles extends Pick<PluginFiles, 'files' | 'entry'> {
	readonly hashes: ReadonlyMap<string, string>;
	/**
	 * The files whose path starts with the whole path of another one by the path of that one. A glob
	 * after the name of a file reads them too. A new one thus changes what a session would read.
	 */
	readonly extensions: ReadonlyMap<string, readonly string[]>;
	/** The digest of the files and the entry. It stands for a plugin that a session observed whole. */
	readonly full: string;
}

export function hashFiles({ files, entry }: Pick<PluginFiles, 'files' | 'entry'>) {
	const hashes = new Map(
		files.entries().map(([path, content]) => [path, hashListed(path, content)]),
	);
	const listed = digestEntries(hashes.entries().map(([path, hash]) => ({ path, hash })));
	const hashed: Writable<HashedFiles> = {
		files,
		hashes,
		// Sorted so that the order of the listing does not matter.
		extensions: new Map(
			extensionsIn(pathTrieOf(files.keys())).map(([path, others]) => [
				path,
				others.toSorted(ascending),
			]),
		),
		full: withEntry(listed, entry),
	};
	if (typeof entry !== 'undefined') hashed.entry = entry;
	return hashed satisfies HashedFiles;
}

/** Every digest of a plugin under its scope. */
export function pluginDigests(
	name: string,
	hashed: HashedFiles,
	scope: ResolvedScope,
	dependencies: Dependencies,
) {
	const { entry, full } = hashed;
	const onDemand = new Map<ExcerptId, string>();
	const parts = Object.fromEntries(surfaceParts(name, hashed, scope.excerpts, onDemand));
	return {
		full,
		surface:
			typeof entry === 'undefined'
				? digestValue({ parts })
				: digestOpen({ parts, entry: withoutMetadata(entry) }),
		scope: scopeDigest(scope, dependencies),
		opaque: scope.code === null,
		dependencies: onDemand,
	} satisfies PluginDigests;
}

/** Yields the parts of each file that stay on the surface. Adds the digest of each other part to `onDemand`. */
function* surfaceParts(
	name: string,
	{ files, hashes, extensions }: HashedFiles,
	excerpts: readonly Excerpt[],
	onDemand: Map<ExcerptId, string>,
) {
	const claimedParts = new Map<string, Set<ExcerptPart>>();
	for (const { path, part, activation } of excerpts) {
		if (activation?.surface === true) continue;
		claimedParts.getOrInsertComputed(path, () => new Set<ExcerptPart>()).add(part);
	}

	for (const [path, content] of files) {
		const hash = hashOf(hashes, path);
		const claimed = claimedParts.get(path);
		if (typeof claimed === 'undefined') {
			yield [path, { file: hash }] as const;
			continue;
		}

		const extended = extensions.get(path);
		for (const part of claimed) {
			const own = part === 'file' ? hash : hashHalf(path, content, part);
			onDemand.set(
				`${name}:${part}:${path}`,
				typeof extended === 'undefined' ? own : digestValue({ own, extended }),
			);
		}

		// A scope can list both halves apart. Nothing of the file is then left.
		if (claimed.has('file') || claimed.size === 2) continue;

		const half = claimed.has('body') ? 'front' : 'body';
		yield [path, { [half]: hashHalf(path, content, half) }] as const;
	}
}

function hashOf(hashes: ReadonlyMap<string, string>, path: string) {
	const hash = hashes.get(path);
	if (typeof hash === 'undefined') throw new TypeError(`The plugin has no file \`${path}\`.`);
	return hash;
}

/** The digest of the files of a plugin, together with the entry that lists it. */
function withEntry(files: string, entry: UnknownRecord | undefined) {
	return typeof entry === 'undefined'
		? files
		: digestOpen({ files, entry: withoutMetadata(entry) });
}

const NO_PROGRAMS: readonly string[] = [];

/**
 * The digest of what the names of a scope invoke and of the declared reads of its plugin. An adapter
 * that derives other names changes it. So does a declaration that reaches another file. No observation
 * of the old shape is then reused. A file that no name invokes is left out. A new one thus reruns only
 * the Cases that could read it. Sets are sorted so that their order does not matter. The full digest of
 * an opaque plugin is in the chain key.
 */
export function scopeDigest(
	{ excerpts, roots, code }: ResolvedScope,
	{ programs: reads, events }: Pick<Dependencies, 'programs' | 'events'>,
) {
	const { programs = NO_PROGRAMS } = code ?? {};
	const invocable: InvocableShape[] = [];
	for (const { path, part, activation } of excerpts) {
		if (typeof activation === 'undefined') continue;

		const { kind, names, includes, executes, surface } = activation;
		invocable.push({
			key: `${part}:${path}`,
			kind,
			names: names.toSorted(ascending),
			includes: includes.toSorted(ascending),
			executes,
			surface,
		});
	}

	return digestValue({
		excerpts: invocable.sort(({ key: a }, { key: b }) => ascending(a, b)),
		opaque: code === null,
		roots: roots.map(({ marker, path }) => ({ marker, path })).sort(compareRoots),
		programs: programs.toSorted(ascending),
		events: inOrder(events),
		reads: inOrder(reads),
	});
}

function inOrder(reaches: DependencyIds) {
	return reaches
		.entries()
		.map(([key, reached]) => ({ key, reached: reached.toSorted(ascending) }))
		.toArray()
		.sort(({ key: a }, { key: b }) => ascending(a, b));
}

/** What the digest covers of an excerpt that a name invokes. */
interface InvocableShape extends JsonObject {
	readonly key: string;
}

function compareRoots({ marker: a, path: c }: Root, { marker: b, path: d }: Root) {
	const byMarker = ascending(a, b);
	return byMarker === 0 ? ascending(c, d) : byMarker;
}

/** A Markdown file that is no UTF-8 has no halves. Either half thus hashes as the whole file. */
function hashHalf(path: string, content: Uint8Array, half: 'front' | 'body') {
	if (!isUtf8(content)) return hashListed(path, content);

	const halves = splitFrontMatter(decoder.decode(content));
	return hashFile(encoder.encode(halves[half]));
}
