import { isUtf8 } from 'node:buffer';

import type { JsonObject } from 'type-fest';

import type { Part, PluginFiles, PluginModel, Root, Unit, UnitId } from '#adapter/harness.ts';
import { compareCodeUnits } from '#order.ts';
import { digestEntries, digestValue, hashFile } from '#run/digest/index.ts';

/** A plugin with its plugin model for one harness. */
export interface ModeledPlugin extends PluginFiles {
	readonly model: PluginModel;
}

type PartKind = Part['part'];

/**
 * The front matter of Claude Code: `---`, a run of whitespace with a line break, then everything up
 * to the next `---` anywhere, and the whitespace after it.
 */
const FRONT_MATTER = /^---\s*\n[\s\S]*?---\s*\n?/u;

const BOM = '\uFEFF';

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const encoder = new TextEncoder();

/** The plugin model that a harness gives a plugin breaks the rules of the contract, which is a bug of the adapter. */
export function checkModel(harness: string, { name, files }: PluginFiles, { units }: PluginModel) {
	const anchors = new Set<string>();

	const names = new Set<string>();
	const owners = new Map<string, Map<PartKind, string>>();
	for (const { anchor, names: own, members } of units) {
		if (!files.has(anchor)) throw fail(`has a unit at ${anchor}, which is no listed file.`);
		if (anchors.has(anchor)) throw fail(`has two units at ${anchor}.`);
		anchors.add(anchor);

		for (const unitName of own) {
			if (names.has(unitName)) throw fail(`gives two units the name ${unitName}.`);
			names.add(unitName);
		}

		for (const { path, part } of members) {
			if (!files.has(path)) {
				throw fail(`has the member ${path} in ${anchor}, which is no listed file.`);
			}
			if (part !== 'file' && !isInert(path)) {
				throw fail(`splits ${path} in ${anchor}, which is no Markdown file.`);
			}

			const claimed = owners.getOrInsertComputed(path, () => new Map<PartKind, string>());
			const other = claimed
				.entries()
				.find(([kind, owner]) => owner !== anchor && overlaps(kind, part));
			if (typeof other !== 'undefined') {
				const [kind, owner] = other;
				throw fail(
					`gives the ${part} of ${path} to ${anchor}, but its ${kind} to ${owner}.`,
				);
			}
			claimed.set(part, anchor);
		}
	}
	for (const { anchor, includes } of units) {
		const unknown = includes.find(include => !anchors.has(include));
		if (typeof unknown !== 'undefined') {
			throw fail(`has ${anchor} include ${unknown}, which is no unit.`);
		}
	}

	function fail(problem: string) {
		return new Error(
			`The plugin model of the harness ${harness} for plugin ${name} ${problem}`,
		);
	}
}

/**
 * A Markdown file is text. Core attributes a path mention only to an inert file: any other file can
 * be a script, or data that a script reads, so its bytes do not decide what enters the context.
 */
export function isInert(path: string) {
	return path.endsWith('.md');
}

/** A whole file overlaps each of its halves. */
function overlaps(a: PartKind, b: PartKind) {
	return a === b || a === 'file' || b === 'file';
}

/** The digests of a plugin under its plugin model for one harness, which the keys and the stored observations cover. */
export interface PluginDigests {
	/** The files and the entry, as the copy has them. */
	readonly full: string;
	/** The surface of the plugin alone, before execution spreads over its set. */
	readonly surface: string;
	readonly model: string;
	/** The digest of each unit by its ID, `<plugin>:<anchor>`. */
	readonly units: ReadonlyMap<UnitId, string>;
}

/** Every digest of a plugin, computed once, so that no key hashes the files again. */
export function pluginDigests(plugin: ModeledPlugin) {
	const { name, model } = plugin;
	return {
		full: fullDigest(plugin),
		surface: surfaceDigest(plugin),
		model: modelDigest(model),
		units: new Map(
			model.units
				.values()
				.map(unit => [`${name}:${unit.anchor}` as const, unitDigest(plugin, unit)]),
		),
	} satisfies PluginDigests;
}

/** A plugin of a set with its digests. */
interface DigestedPlugin {
	readonly model: Pick<PluginModel, 'executes'>;
	readonly digests: PluginDigests;
}

/**
 * The surface digest and the model digest of each plugin of a set, in set order. A process of a
 * plugin can read the files of every plugin of the session, so when any plugin of the set runs code,
 * every plugin of the set has its full digest as its surface digest.
 */
export function surfaceDigests(set: readonly DigestedPlugin[]) {
	const executes = set.some(({ model }) => model.executes);
	return set.values().map(({ digests }) => ({
		surface: executes ? digests.full : digests.surface,
		model: digests.model,
	}));
}

/**
 * The digest of the surface: every part that no unit claims, and the entry. A plugin that runs code
 * in every session can read any of its files, so all of it is surface.
 */
export function surfaceDigest(plugin: ModeledPlugin) {
	const { model, files, entry } = plugin;
	if (model.executes) return fullDigest(plugin);

	const claimed = new Map<string, Set<PartKind>>();
	for (const { path, part } of model.units.flatMap(({ members }) => members)) {
		claimed.getOrInsertComputed(path, () => new Set<PartKind>()).add(part);
	}

	const parts = Array.from(files.keys(), path => {
		const kinds = surfaceKinds(claimed.get(path) ?? new Set<PartKind>());
		return [path, kinds] as const;
	}).filter(([, kinds]) => kinds.length > 0);
	return digestParts(plugin, parts, entry);
}

/** What the units leave of a file: all of it, the half of a Markdown file that they do not claim, or nothing. */
function surfaceKinds(claimed: ReadonlySet<PartKind>) {
	if (claimed.size === 0) return ['file'] as const;
	return claimed.has('file')
		? []
		: (['front', 'body'] as const).filter(kind => !claimed.has(kind));
}

/**
 * The digest of the files and the entry, as the copy has them: the surface digest of a plugin whose
 * set runs code, and the digest of a plugin that a session observed whole.
 */
export function fullDigest({ files, entry }: PluginFiles) {
	const entries = Array.from(files, ([path, content]) => ({ path, hash: hashFile(content) }));
	return withEntry(digestEntries(entries), entry);
}

/** The digest of the files of a plugin, together with the entry that lists it. */
function withEntry(files: string, entry: JsonObject | undefined) {
	return typeof entry === 'undefined' ? files : digestValue({ files, entry });
}

/** The digest of the members of a unit. */
export function unitDigest(plugin: PluginFiles, { members }: Unit) {
	const kinds = Map.groupBy(members, ({ path }) => path);
	const parts = Array.from(kinds, ([path, own]) => [path, own.map(({ part }) => part)] as const);
	return digestParts(plugin, parts);
}

/**
 * The digest of the shape of a model. An adapter that classifies the same files differently changes
 * it, so that no observation of the old shape is reused. Sets are sorted, so that their order does
 * not matter.
 */
export function modelDigest({ units, executes, roots }: PluginModel) {
	return digestValue({
		units: units
			.map(({ anchor, names, members, includes, executes: runs }) => ({
				anchor,
				names: names.toSorted(compareCodeUnits),
				members: members.map(({ path, part }) => `${part}:${path}`).sort(compareCodeUnits),
				includes: includes.toSorted(compareCodeUnits),
				executes: runs,
			}))
			.sort(({ anchor: a }, { anchor: b }) => compareCodeUnits(a, b)),
		executes,
		roots: roots.map(({ marker, path }) => ({ marker, path })).sort(compareRoots),
	});
}

function compareRoots({ marker: a, path: c }: Root, { marker: b, path: d }: Root) {
	const byMarker = compareCodeUnits(a, b);
	return byMarker === 0 ? compareCodeUnits(c, d) : byMarker;
}

/** The hash of each part by path and kind. A missing path counts as empty, as in `digestPaths`. */
function digestParts(
	{ files }: PluginFiles,
	parts: readonly (readonly [string, readonly PartKind[]])[],
	entry?: JsonObject,
) {
	const hashes = Object.fromEntries(
		parts.map(([path, kinds]) => {
			const content = files.get(path) ?? new Uint8Array();
			return [path, Object.fromEntries(kinds.map(kind => [kind, hashPart(content, kind)]))];
		}),
	);
	return digestValue(typeof entry === 'undefined' ? { parts: hashes } : { parts: hashes, entry });
}

/** A Markdown file that is no UTF-8 has no halves, so either half hashes as the whole file. */
function hashPart(content: Uint8Array, kind: PartKind) {
	if (kind === 'file' || !isUtf8(content)) return hashFile(content);
	const halves = splitFrontMatter(decoder.decode(content));
	return hashFile(encoder.encode(halves[kind]));
}

/**
 * Splits a Markdown file into its front matter and its body as Claude Code does, after it turns every
 * CRLF into LF. `front` holds the delimiters and is empty without front matter. Together, `front`
 * and `body` are the whole text, so that an edit anywhere changes one of them.
 */
export function splitFrontMatter(text: string) {
	const normalized = text.replaceAll('\r\n', '\n');
	const bom = normalized.startsWith(BOM) ? BOM : '';
	const match = FRONT_MATTER.exec(normalized.slice(bom.length));
	if (match === null) return { front: '', body: normalized };

	const front = `${bom}${match[0]}`;
	return { front, body: normalized.slice(front.length) };
}
