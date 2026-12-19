import { isUtf8 } from 'node:buffer';

import type { JsonObject } from 'type-fest';

import type {
	ExcerptId,
	ExcerptKey,
	ExcerptPart,
	PluginFiles,
	PluginScope,
	Root,
} from '#adapter/harness.ts';
import type { TriggerKind } from '#contract/grade.ts';
import { compareCodeUnits } from '#order.ts';
import { digestEntries, digestValue, hashFile } from '#run/digest/index.ts';

import { splitFrontMatter } from './front.ts';
import type { DeclaredReads } from './reads.ts';

/** A plugin with its plugin scope for one harness. */
export interface ScopedPlugin extends PluginFiles {
	readonly scope: PluginScope;
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

/** The plugin scope that a harness gives a plugin breaks the rules of the contract. Such a scope is a bug of the adapter. */
export function checkScope(
	harness: string,
	{ name, files }: PluginFiles,
	{ excerpts }: PluginScope,
) {
	const claimed = new Map<string, Set<ExcerptPart>>();
	// The `Skill` tool and the `Agent` tool look up their names apart. A skill and an agent can share one.
	const named = new Set<`${TriggerKind}:${string}`>();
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
		if (names.length === 0) throw fail(`gives the ${part} of ${path} no name.`);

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
			`The plugin scope of the harness ${harness} for plugin ${name} ${problem}`,
		);
	}
}

/**
 * A Markdown file is text. Core attributes a path mention only to an inert file: any other file can
 * be a script, or data that a script reads. Its bytes therefore do not decide what enters the context.
 */
export function isInert(path: string) {
	return path.endsWith('.md');
}

/** A whole file overlaps each of its halves. */
function overlaps(a: ExcerptPart, b: ExcerptPart) {
	return a === b || a === 'file' || b === 'file';
}

/** The digests of a plugin under its plugin scope for one harness, which the keys and the stored observations cover. */
export interface PluginDigests {
	/** The files and the entry as the copy has them. */
	readonly full: string;
	/** The surface of the plugin alone before execution spreads over its set. */
	readonly surface: string;
	readonly scope: string;
	/** The digest of each excerpt that the scope lists by its ID. */
	readonly excerpts: ReadonlyMap<ExcerptId, string>;
}

/**
 * Every digest of a plugin under its scope and its declared reads. `full` is the `fullDigest` of its
 * files, which no scope changes. A copy thus hashes them once for every harness.
 */
export function pluginDigests(plugin: ScopedPlugin, full: string, reads: DeclaredReads) {
	const { name, files, scope } = plugin;
	return {
		full,
		surface: surfaceDigest(plugin),
		scope: scopeDigest(scope, reads),
		excerpts: new Map(
			scope.excerpts
				.values()
				.map(({ path, part }) => [
					`${name}:${part}:${path}` as const,
					hashPart(files.get(path) ?? new Uint8Array(), part),
				]),
		),
	} satisfies PluginDigests;
}

/** A plugin of a set with its digests. */
interface DigestedPlugin {
	readonly scope: Pick<PluginScope, 'executes'>;
	readonly digests: Pick<PluginDigests, 'full' | 'surface' | 'scope'>;
}

/**
 * The surface digest and the scope digest of each plugin of a set in set order. A process of a
 * plugin can read the files of every plugin of the session. When any plugin of the set runs code,
 * every plugin of the set has its full digest as its surface digest.
 */
export function surfaceDigests(set: readonly DigestedPlugin[]) {
	const executes = set.some(({ scope }) => scope.executes);
	return set.values().map(({ digests }) => ({
		surface: executes ? digests.full : digests.surface,
		scope: digests.scope,
	}));
}

/** The digest of the surface: every excerpt that the scope does not list as on demand and the entry. */
export function surfaceDigest({ scope, files, entry }: ScopedPlugin) {
	const claimed = new Map<string, Set<ExcerptPart>>();
	for (const { path, part, activation } of scope.excerpts) {
		if (activation?.surface === true) continue;
		claimed.getOrInsertComputed(path, () => new Set<ExcerptPart>()).add(part);
	}

	const parts = Object.fromEntries(
		files
			.entries()
			.map(
				([path, content]) =>
					[
						path,
						surfaceKinds(claimed.get(path) ?? new Set<ExcerptPart>()),
						content,
					] as const,
			)
			.filter(([, kinds]) => kinds.length > 0)
			.map(([path, kinds, content]) => [
				path,
				Object.fromEntries(kinds.map(kind => [kind, hashPart(content, kind)])),
			]),
	);
	return digestValue(typeof entry === 'undefined' ? { parts } : { parts, entry });
}

/** What the listed excerpts leave of a file: all of it, the half of a Markdown file that they do not list, or nothing. */
function surfaceKinds(claimed: ReadonlySet<ExcerptPart>) {
	if (claimed.size === 0) return ['file'] as const;
	return claimed.has('file')
		? []
		: (['front', 'body'] as const).filter(kind => !claimed.has(kind));
}

/**
 * The digest of the files and the entry as the copy has them: the surface digest of a plugin whose
 * set runs code and the digest of a plugin that a session observed whole.
 */
export function fullDigest({ files, entry }: PluginFiles) {
	const entries = Array.from(files, ([path, content]) => ({ path, hash: hashFile(content) }));
	return withEntry(digestEntries(entries), entry);
}

/** The digest of the files of a plugin, together with the entry that lists it. */
function withEntry(files: string, entry: JsonObject | undefined) {
	return typeof entry === 'undefined' ? files : digestValue({ files, entry });
}

/**
 * The digest of the shape of a scope and of the declared reads of its plugin. An adapter that
 * classifies the same files differently changes it. So does a declaration that reaches other files.
 * No observation of the old shape is then reused. Sets are sorted so that their order does not
 * matter. The full digest of a plugin that runs code in every session is in the chain key. Its
 * declarations narrow nothing and stay out.
 */
export function scopeDigest({ excerpts, executes, roots }: PluginScope, reads: DeclaredReads) {
	const closures = new Map<ReadonlySet<string>, string>();
	return digestValue({
		excerpts: excerpts
			.map(({ path, part, activation }) => ({
				key: `${part}:${path}`,
				activation:
					typeof activation === 'undefined'
						? null
						: {
								kind: activation.kind,
								names: activation.names.toSorted(compareCodeUnits),
								includes: activation.includes.toSorted(compareCodeUnits),
								executes: activation.executes,
								surface: activation.surface,
							},
			}))
			.sort(({ key: a }, { key: b }) => compareCodeUnits(a, b)),
		executes,
		roots: roots.map(({ marker, path }) => ({ marker, path })).sort(compareRoots),
		// The files that the same entries select share one closure. Each closure is digested once.
		reads: executes
			? []
			: reads
					.entries()
					.map(([file, reached]) => ({
						file,
						reached: closures.getOrInsertComputed(reached, () =>
							digestValue([...reached].sort(compareCodeUnits)),
						),
					}))
					.toArray()
					.sort(({ file: a }, { file: b }) => compareCodeUnits(a, b)),
	});
}

function compareRoots({ marker: a, path: c }: Root, { marker: b, path: d }: Root) {
	const byMarker = compareCodeUnits(a, b);
	return byMarker === 0 ? compareCodeUnits(c, d) : byMarker;
}

/** A Markdown file that is no UTF-8 has no halves. Either half thus hashes as the whole file. */
function hashPart(content: Uint8Array, kind: ExcerptPart) {
	if (kind === 'file' || !isUtf8(content)) return hashFile(content);

	const halves = splitFrontMatter(decoder.decode(content));
	return hashFile(encoder.encode(halves[kind]));
}
