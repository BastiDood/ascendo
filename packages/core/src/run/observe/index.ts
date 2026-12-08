import type { PluginScope, SessionReads, Unit, UnitId } from '#adapter/harness.ts';
import { linesOf } from '#lines.ts';
import { isInert } from '#run/plugin/index.ts';

import { markersOf, mentionsIn, type Markers, type Mention, type RootedPlugin } from './mention.ts';
import { decodeEscapes, normalizeText } from './normalize.ts';

/** A plugin that a session loaded. Its scope is that of the harness of the session. */
export interface SessionPlugin extends RootedPlugin {
	readonly scope: PluginScope;
}

/** The text that made a plugin whole as the harness gave it: a call or a line of an output. */
export interface Cause {
	readonly kind: 'call' | 'output';
	readonly text: string;
}

/** A pessimization that no call and no output caused. */
export interface UncausedPessimization {
	readonly plugin: string;
	readonly reason: 'opaque' | 'executes' | 'unmapped';
}

/** A pessimization that a call or a line of an output caused. */
export interface CausedPessimization {
	readonly plugin: string;
	readonly reason: 'unexplained' | 'file';
	readonly cause: Cause;
}

/** A loss of fine-grained reuse: the session observed the whole plugin. */
export type Pessimization = UncausedPessimization | CausedPessimization;

/** Why a session observed a plugin whole. */
export type PessimizationReason = Pessimization['reason'];

/** What a session observed of its plugins. */
export interface Observed {
	/** The plugins that the session observed whole. */
	readonly whole: ReadonlySet<string>;
	readonly units: ReadonlySet<UnitId>;
	readonly pessimized: readonly Pessimization[];
}

/** A unit of a loaded plugin. */
interface LoadedUnit {
	readonly id: UnitId;
	readonly plugin: string;
	readonly unit: Unit;
}

/** The units of each file by plugin: the unit that the file anchors and each unit that it is a member of. */
type Owners = ReadonlyMap<string, ReadonlyMap<string, readonly UnitId[]>>;

/** The texts of the causes of a reason by their kind. A reason that no call and no output causes holds none. */
type CauseTexts = Map<Cause['kind'], Set<string>>;

/**
 * The units and the whole plugins that a session observed: the units that its harness loaded and
 * the files that its calls and its outputs spell after a root of a plugin. Whatever the session
 * reached in a way that names no unit makes a plugin whole.
 */
export function observeSession(
	plugins: readonly SessionPlugin[],
	{ units, whole, calls, outputs, opaque }: SessionReads,
) {
	const tally = new Tally(plugins.map(({ name }) => name));
	if (opaque) {
		tally.pessimizeAll(plugin => ({ plugin, reason: 'opaque' }));
		return tally.observed();
	}

	const loaded = loadedUnits(plugins);
	for (const plugin of whole) tally.pessimize({ plugin, reason: 'unmapped' });
	for (const { id, unit } of closeIncludes(loaded, units)) {
		tally.units.add(id);
		if (unit.executes) tally.pessimizeAll(plugin => ({ plugin, reason: 'executes' }));
	}

	const { calls: callMarkers, outputs: outputMarkers } = markersOf(plugins);
	const owners = ownersOf(loaded.values());
	for (const { cause, markers } of textsOf(calls, outputs, callMarkers, outputMarkers)) {
		for (const mention of mentionsOf(cause.text, markers)) {
			tally.attribute(mention, cause, owners);
		}
	}
	return tally.observed();
}

/**
 * Each call is one text. A `..` after a `cd` into a root climbs from it. Each line of an output is
 * one text. A printed path ends at its line. A `..` on a later line climbs from no marker. A line
 * that spells no marker and holds no escape mentions nothing. Only the other lines are texts.
 */
function* textsOf(
	calls: readonly string[],
	outputs: readonly string[],
	callMarkers: Markers,
	outputMarkers: Markers,
) {
	for (const text of calls) {
		yield { cause: { kind: 'call', text } satisfies Cause, markers: callMarkers };
	}
	for (const output of outputs) {
		const marked = markedLines(normalizeText(output), outputMarkers.keys());
		let index = 0;
		for (const { line } of linesOf(output)) {
			if (marked.has(index) || line.includes('%')) {
				yield {
					cause: { kind: 'output', text: line } satisfies Cause,
					markers: outputMarkers,
				};
			}
			++index;
		}
	}
}

/**
 * The index of each line of the normalized text that spells a marker. Normalization keeps every line
 * break. Line `n` of the normalized text is therefore the normalized line `n` of the text.
 */
function markedLines(normalized: string, markers: Iterable<string>) {
	const marked = new Set<number>();
	for (const marker of markers) {
		let line = 0;
		let lineEnd = normalized.indexOf('\n');
		for (
			let at = normalized.indexOf(marker);
			at !== -1;
			at = normalized.indexOf(marker, at + 1)
		) {
			while (lineEnd !== -1 && lineEnd < at) {
				++line;
				lineEnd = normalized.indexOf('\n', lineEnd + 1);
			}
			marked.add(line);
		}
	}
	return marked;
}

/** What a session observed so far. */
class Tally {
	readonly units = new Set<UnitId>();
	readonly #names: readonly string[];
	readonly #whole = new Set<string>();
	readonly #pessimized: Pessimization[] = [];
	/** The causes of each reason of each plugin that pessimized it. */
	readonly #seen = new Map<string, Map<PessimizationReason, CauseTexts>>();

	constructor(names: readonly string[]) {
		this.#names = names;
	}

	observed() {
		return {
			whole: this.#whole,
			units: this.units,
			pessimized: this.#pessimized,
		} satisfies Observed;
	}

	/**
	 * An inert file observes its units. A surface file observes nothing. A file that is not inert can be a
	 * script, which can read any plugin. A mention that names no file names a directory, a glob, or
	 * a variable, whose reads observation cannot tell.
	 */
	attribute(mention: Mention, cause: Cause, owners: Owners) {
		switch (mention.type) {
			case 'unexplained':
				this.pessimizeAll(plugin => ({ plugin, reason: 'unexplained', cause }));
				return;
			case 'named': {
				const { plugin, files } = mention;
				if (files.length === 0) this.pessimize({ plugin, reason: 'unexplained', cause });
				if (!files.every(file => isInert(file))) {
					this.pessimizeAll(name => ({ plugin: name, reason: 'file', cause }));
				}
				for (const file of files) {
					for (const id of owners.get(plugin)?.get(file) ?? []) this.units.add(id);
				}
			}
		}
	}

	/** The pessimization of each loaded plugin. */
	pessimizeAll(pessimizationOf: (plugin: string) => Pessimization) {
		for (const name of this.#names) this.pessimize(pessimizationOf(name));
	}

	pessimize(pessimization: Pessimization) {
		const { plugin } = pessimization;
		if (!this.#names.includes(plugin)) {
			throw new Error(`The session observed the plugin ${plugin}, which it did not load.`);
		}
		this.#whole.add(plugin);
		if (this.#isNew(pessimization)) this.#pessimized.push(pessimization);
	}

	/** Whether no pessimization with the same plugin, reason, and cause came before. */
	#isNew(pessimization: Pessimization) {
		const { plugin, reason } = pessimization;
		const reasons = this.#seen.getOrInsertComputed(
			plugin,
			() => new Map<PessimizationReason, CauseTexts>(),
		);
		const reasonCount = reasons.size;
		const causes = reasons.getOrInsertComputed(
			reason,
			() => new Map<Cause['kind'], Set<string>>(),
		);
		if (!('cause' in pessimization)) return reasons.size > reasonCount;
		const { kind, text } = pessimization.cause;
		const texts = causes.getOrInsertComputed(kind, () => new Set<string>());
		const textCount = texts.size;
		texts.add(text);
		return texts.size > textCount;
	}
}

function loadedUnits(plugins: readonly SessionPlugin[]) {
	const loaded = new Map<UnitId, LoadedUnit>();
	for (const { name: plugin, scope } of plugins) {
		for (const unit of scope.units) {
			const id = `${plugin}:${unit.anchor}` as const;
			loaded.set(id, { id, plugin, unit });
		}
	}
	return loaded;
}

/** The units that the harness loaded and every unit that one of them includes. An agent preloads skills this way. */
function closeIncludes(loaded: ReadonlyMap<UnitId, LoadedUnit>, ids: readonly UnitId[]) {
	const closed = new Map<UnitId, LoadedUnit>();
	const pending = [...ids];
	for (let id = pending.pop(); typeof id !== 'undefined'; id = pending.pop()) {
		if (closed.has(id)) continue;
		const loadedUnit = loaded.get(id);
		if (typeof loadedUnit === 'undefined') {
			throw new TypeError(`The session observed ${id}, which is no unit of a loaded plugin.`);
		}
		closed.set(id, loadedUnit);
		const { plugin, unit } = loadedUnit;
		pending.push(...unit.includes.map(anchor => `${plugin}:${anchor}` as const));
	}
	return closed.values();
}

function ownersOf(units: Iterable<LoadedUnit>) {
	const owners = new Map<string, Map<string, UnitId[]>>();
	for (const { id, plugin, unit } of units) {
		const files = owners.getOrInsertComputed(plugin, () => new Map<string, UnitId[]>());
		for (const path of new Set([
			unit.anchor,
			...unit.members.map(({ path: member }) => member),
		])) {
			files.getOrInsertComputed(path, () => []).push(id);
		}
	}
	return owners satisfies Owners;
}

/** The mentions in the text and in a second copy with every `%XX` escape decoded as in a `file:` URL. */
function* mentionsOf(text: string, markers: Markers) {
	yield* mentionsIn(normalizeText(text), markers);
	if (!text.includes('%')) return;
	const decoded = decodeEscapes(text);
	if (decoded !== text) yield* mentionsIn(normalizeText(decoded), markers);
}
