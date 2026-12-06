import type { PluginModel, SessionReads, Unit, UnitId } from '#adapter/harness.ts';
import { isInert } from '#run/plugin/index.ts';

import { markersOf, mentionsIn, type Markers, type Mention } from './mention.ts';
import { decodeEscapes, normalizeText } from './normalize.ts';

/** A plugin that a session loaded, with its plugin model for the harness of the session. */
export interface SessionPlugin {
	readonly name: string;
	/** The POSIX path of the plugin root below the copy, `+plugins/`, such as `plugins/tracker`. */
	readonly copy: string;
	/** The POSIX path of each listed file below the plugin root. */
	readonly files: Iterable<string>;
	readonly model: PluginModel;
}

/** Why a session observed a plugin whole. */
export type PessimizationReason = 'unexplained' | 'file' | 'executes' | 'opaque';

/** A loss of fine-grained reuse: the session observed the whole plugin. */
export interface Pessimization {
	readonly plugin: string;
	readonly reason: PessimizationReason;
	/** The call, or the line of an output, that made the plugin whole, as the harness gave it. */
	readonly call?: string;
}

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

/** The units of each file by plugin: the unit that the file anchors, and each unit that it is a member of. */
type Owners = ReadonlyMap<string, ReadonlyMap<string, readonly UnitId[]>>;

/**
 * The units and the whole plugins that a session observed: the units that its harness loaded, and
 * the files that its calls and its outputs spell after a root of a plugin. Whatever the session
 * reached in a way that names no unit makes a plugin whole.
 */
export function observeSession(
	plugins: readonly SessionPlugin[],
	{ units, whole, calls, outputs, opaque }: SessionReads,
) {
	const tally = new Tally(plugins.map(({ name }) => name));
	if (opaque) {
		tally.pessimizeAll('opaque');
		return tally.observed();
	}

	const loaded = loadedUnits(plugins);
	for (const plugin of whole) tally.pessimize(plugin, 'unexplained');
	for (const { id, unit } of closeIncludes(loaded, units)) {
		tally.units.add(id);
		if (unit.executes) tally.pessimizeAll('executes');
	}

	const { calls: callMarkers, outputs: outputMarkers } = markersOf(
		plugins.map(({ name, copy, files, model }) => ({ name, copy, files, roots: model.roots })),
	);
	const owners = ownersOf(loaded.values());
	// A printed path ends at its line, so a `..` on a later line of an output climbs from no marker.
	// A call stays one text: a `..` after a `cd` into a root climbs from it.
	const texts = [
		...calls.map(text => ({ text, markers: callMarkers })),
		...outputs.flatMap(output =>
			output.split('\n').map(text => ({ text, markers: outputMarkers })),
		),
	];
	for (const { text, markers } of texts) {
		for (const mention of mentionsOf(text, markers)) tally.attribute(mention, text, owners);
	}
	return tally.observed();
}

/** What a session observed so far. */
class Tally {
	readonly units = new Set<UnitId>();
	readonly #names: readonly string[];
	readonly #whole = new Set<string>();
	readonly #pessimized = new Map<string, Pessimization>();

	constructor(names: readonly string[]) {
		this.#names = names;
	}

	observed() {
		return {
			whole: this.#whole,
			units: this.units,
			pessimized: [...this.#pessimized.values()],
		} satisfies Observed;
	}

	/**
	 * An inert file observes its units, and a surface file nothing. A file that is not inert can be a
	 * script, which can read any plugin. A mention that names no file names a directory, a glob, or
	 * a variable, whose reads observation cannot tell.
	 */
	attribute(mention: Mention, call: string, owners: Owners) {
		switch (mention.type) {
			case 'unexplained':
				this.pessimizeAll('unexplained', call);
				return;
			case 'named': {
				const { plugin, files } = mention;
				if (files.length === 0) this.pessimize(plugin, 'unexplained', call);
				if (!files.every(file => isInert(file))) this.pessimizeAll('file', call);
				for (const file of files) {
					for (const id of owners.get(plugin)?.get(file) ?? []) this.units.add(id);
				}
			}
		}
	}

	pessimizeAll(reason: PessimizationReason, call?: string) {
		for (const name of this.#names) this.pessimize(name, reason, call);
	}

	pessimize(plugin: string, reason: PessimizationReason, call?: string) {
		if (!this.#names.includes(plugin)) {
			throw new Error(`The session observed the plugin ${plugin}, which it did not load.`);
		}
		this.#whole.add(plugin);
		const pessimization =
			typeof call === 'undefined' ? { plugin, reason } : { plugin, reason, call };
		this.#pessimized.set(JSON.stringify([plugin, reason, call]), pessimization);
	}
}

function loadedUnits(plugins: readonly SessionPlugin[]) {
	const loaded = new Map<UnitId, LoadedUnit>();
	for (const { name: plugin, model } of plugins) {
		for (const unit of model.units) {
			const id = `${plugin}:${unit.anchor}` as const;
			loaded.set(id, { id, plugin, unit });
		}
	}
	return loaded;
}

/** The units that the harness loaded, and every unit that one of them includes, as an agent preloads skills. */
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

/** The mentions in the text, and in a second copy with every `%XX` escape decoded, as in a `file:` URL. */
function mentionsOf(text: string, markers: Markers) {
	const copies = text.includes('%') ? [text, decodeEscapes(text)] : [text];
	return copies.flatMap(copy => mentionsIn(normalizeText(copy), markers));
}
