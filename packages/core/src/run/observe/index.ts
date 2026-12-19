import type { ExcerptId, Activation, PluginScope, SessionReads } from '#adapter/harness.ts';
import { linesOf } from '#lines.ts';
import { isInert, type DeclaredReads } from '#run/plugin/index.ts';

import { markersOf, mentionsIn, type Markers, type Mention, type RootedPlugin } from './mention.ts';
import { decodeEscapes, normalizeText } from './normalize.ts';

/** What observation looks up for one plugin under the scope of one harness. Discovery builds it once. */
export interface ExcerptIndex {
	/** The excerpts that the scope lists by the path of their file. A surface file has none. */
	readonly excerpts: ReadonlyMap<string, readonly ExcerptId[]>;
	/** The excerpts that the harness loads without a path with how it loads them. */
	readonly activations: ReadonlyMap<ExcerptId, Activation>;
	/**
	 * Each script that `dangerouslyDeclaredReads` declares with the excerpts of every file that running it can read.
	 * The scripts that share a closure share its list.
	 */
	readonly reads: ReadonlyMap<string, readonly ExcerptId[]>;
}

/** A plugin that a session loaded. Its scope and its index are those of the harness of the session. */
export interface SessionPlugin extends RootedPlugin {
	readonly scope: Pick<PluginScope, 'roots' | 'executes'>;
	readonly index: ExcerptIndex;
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

/** A loss of reuse by excerpt: the session observed the whole plugin. */
export type Pessimization = UncausedPessimization | CausedPessimization;

/** Why a session observed a plugin whole. */
export type PessimizationReason = Pessimization['reason'];

/** A mention of scripts that `dangerouslyDeclaredReads` declares. The session observed what they read by the word of the author. */
export interface Disclosure {
	readonly plugin: string;
	/** The declared scripts that the cause names, in the order of the mention. */
	readonly files: readonly string[];
	readonly cause: Cause;
}

/** What a session observed of its plugins. */
export interface Observed {
	/** The plugins that the session observed whole. */
	readonly whole: ReadonlySet<string>;
	readonly excerpts: ReadonlySet<ExcerptId>;
	readonly pessimized: readonly Pessimization[];
	readonly disclosed: readonly Disclosure[];
}

/** The lookups of observation for one plugin under one scope. */
export function excerptIndexOf(plugin: string, { excerpts }: PluginScope, reads: DeclaredReads) {
	const byPath = new Map<string, ExcerptId[]>();
	const activations = new Map<ExcerptId, Activation>();
	for (const { path, part, activation } of excerpts) {
		const id = `${plugin}:${part}:${path}` as const;

		// The chain key covers a surface excerpt. A mention of it observes nothing.
		if (activation?.surface !== true) byPath.getOrInsertComputed(path, () => []).push(id);
		if (typeof activation !== 'undefined') activations.set(id, activation);
	}

	const closures = new Map<ReadonlySet<string>, readonly ExcerptId[]>();
	return {
		excerpts: byPath,
		activations,
		reads: new Map(
			reads.entries().map(([file, reached]) => [
				file,
				closures.getOrInsertComputed(reached, () => {
					const excerpts: ExcerptId[] = [];
					for (const path of reached) {
						// A surface file of the closure has no excerpt to observe.
						const ids = byPath.get(path);
						if (typeof ids !== 'undefined') excerpts.push(...ids);
					}
					return excerpts;
				}),
			]),
		),
	} satisfies ExcerptIndex;
}

/**
 * The excerpts and the whole plugins that a session observed: the excerpts that its harness loaded
 * and the files that its calls and its outputs spell after a root of a plugin. Whatever the session
 * reached in a way that names no excerpt makes a plugin whole. A declared script observes what it
 * reads with a disclosure.
 */
export function observeSession(
	plugins: readonly SessionPlugin[],
	{ excerpts, whole, calls, outputs, opaque }: SessionReads,
) {
	const tally = new Tally(plugins);

	if (opaque) {
		tally.pessimizeAll(plugin => ({ plugin, reason: 'opaque' }));
		return tally.observed();
	}

	const indexes = new Map(plugins.map(({ name, index }) => [name, index]));

	for (const plugin of whole) tally.pessimize({ plugin, reason: 'unmapped' });
	tally.load(excerpts, indexes);

	const { calls: callMarkers, outputs: outputMarkers } = markersOf(plugins);
	for (const { cause, markers } of textsOf(calls, outputs, callMarkers, outputMarkers)) {
		for (const mention of mentionsOf(cause.text, markers)) {
			tally.attribute(mention, cause, indexes);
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
	readonly #excerpts = new Set<ExcerptId>();
	readonly #names: readonly string[];
	readonly #whole = new Set<string>();
	readonly #pessimized: Pessimization[] = [];
	readonly #disclosed: Disclosure[] = [];
	/** The causes of each reason of each plugin that pessimized it. */
	readonly #seen = new Map<string, Map<PessimizationReason, CauseTexts>>();
	/** The scripts of each cause of each plugin that disclosed them, joined by NUL. */
	readonly #disclosures = new Map<string, Map<Cause['kind'], Map<string, Set<string>>>>();
	/** The closures that the session observed. Scripts that share a closure share its list. */
	readonly #closures = new Set<readonly ExcerptId[]>();
	/**
	 * Whether a plugin of the session runs code in every session. The chain key then holds the full
	 * digest of every plugin of the session. A declaration narrows nothing.
	 */
	readonly #executes: boolean;

	constructor(plugins: readonly SessionPlugin[]) {
		this.#names = plugins.map(({ name }) => name);
		this.#executes = plugins.some(({ scope }) => scope.executes);
	}

	/**
	 * The full digest of a whole plugin covers each of its excerpts. Its reuse trusts no declaration.
	 * Its excerpts and its disclosures are left out.
	 */
	observed() {
		return {
			whole: this.#whole,
			excerpts: new Set(
				this.#excerpts
					.values()
					.filter(id => !this.#whole.has(id.slice(0, id.indexOf(':')))),
			),
			pessimized: this.#pessimized,
			disclosed: this.#disclosed.filter(({ plugin }) => !this.#whole.has(plugin)),
		} satisfies Observed;
	}

	/**
	 * An inert file observes its excerpts. A surface file observes nothing. A script that
	 * `dangerouslyDeclaredReads` declares observes what it reads with a disclosure. Any other script can read any
	 * plugin. A mention that names no file names a directory, a glob, or a variable, whose reads
	 * observation cannot tell.
	 */
	attribute(mention: Mention, cause: Cause, indexes: ReadonlyMap<string, ExcerptIndex>) {
		switch (mention.type) {
			case 'unexplained':
				this.pessimizeAll(plugin => ({ plugin, reason: 'unexplained', cause }));
				return;
			case 'named': {
				const { plugin, files } = mention;
				if (files.length === 0) {
					this.pessimize({ plugin, reason: 'unexplained', cause });
					return;
				}

				const index = indexes.get(plugin);
				if (typeof index === 'undefined') {
					throw new TypeError(
						`The session mentioned the plugin ${plugin}, which it did not load.`,
					);
				}

				const declared: string[] = [];
				let undeclared = false;
				for (const file of files) {
					if (isInert(file)) {
						const ids = index.excerpts.get(file);
						if (typeof ids === 'undefined') continue;
						for (const id of ids) this.#excerpts.add(id);
						continue;
					}

					const reached = index.reads.get(file);
					if (this.#executes || typeof reached === 'undefined') {
						undeclared = true;
						continue;
					}
					declared.push(file);
					if (this.#closures.has(reached)) continue;
					this.#closures.add(reached);
					for (const id of reached) this.#excerpts.add(id);
				}

				if (undeclared) {
					this.pessimizeAll(name => ({ plugin: name, reason: 'file', cause }));
				} else if (declared.length > 0) {
					this.#disclose({ plugin, files: declared, cause });
				}
			}
		}
	}

	/**
	 * Observes each excerpt that the harness loaded and every excerpt that one of them includes. An
	 * agent preloads skills this way. An excerpt that runs code makes every loaded plugin whole. A
	 * process can read the files of every plugin.
	 */
	load(ids: readonly ExcerptId[], indexes: ReadonlyMap<string, ExcerptIndex>) {
		const pending = [...ids];
		for (let id = pending.pop(); typeof id !== 'undefined'; id = pending.pop()) {
			if (this.#excerpts.has(id)) continue;

			const plugin = id.slice(0, id.indexOf(':'));
			const activation = indexes.get(plugin)?.activations.get(id);
			if (typeof activation === 'undefined') {
				throw new TypeError(`The session loaded ${id}, which no loaded plugin invokes.`);
			}

			this.#excerpts.add(id);
			pending.push(...activation.includes.map(key => `${plugin}:${key}` as const));
			if (activation.executes) {
				this.pessimizeAll(name => ({ plugin: name, reason: 'executes' }));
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

	#disclose(disclosure: Disclosure) {
		const {
			plugin,
			files,
			cause: { kind, text },
		} = disclosure;
		const scripts = this.#disclosures
			.getOrInsertComputed(plugin, () => new Map<Cause['kind'], Map<string, Set<string>>>())
			.getOrInsertComputed(kind, () => new Map<string, Set<string>>())
			.getOrInsertComputed(text, () => new Set<string>());
		const key = files.join('\0');
		if (scripts.has(key)) return;
		scripts.add(key);
		this.#disclosed.push(disclosure);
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

/** The texts of the causes of a reason by their kind. A reason that no call and no output causes holds none. */
type CauseTexts = Map<Cause['kind'], Set<string>>;

/** The mentions in the text and in a second copy with every `%XX` escape decoded as in a `file:` URL. */
function* mentionsOf(text: string, markers: Markers) {
	yield* mentionsIn(normalizeText(text), markers);
	if (!text.includes('%')) return;

	const decoded = decodeEscapes(text);
	if (decoded !== text) yield* mentionsIn(normalizeText(decoded), markers);
}
