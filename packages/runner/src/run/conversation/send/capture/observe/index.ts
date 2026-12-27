import { linesOf } from '@ascendo/adapter/lines';
import { restoringPlugins, type PathMap } from '@ascendo/adapter/locations';
import type { EvidenceGap } from '@ascendo/core';
import type { ExcerptId, Activation, AgentOutcome, SessionRecord } from '@ascendo/core/harness';
import type {
	Cause,
	Disclosure,
	Pessimization,
	PessimizationReason,
	ScriptDisclosure,
} from '@ascendo/reporter';

import {
	COPY_MARKER,
	copyRoot,
	markersOf,
	mentionsInCall,
	mentionsOf,
	normalizeText,
	pathTrieOf,
	programOf,
	type CallNames,
	type Markers,
	type Mention,
	type PathTrie,
	type Program,
} from '#mentions/index.ts';
import { isInert, type ResolvedScope, type ScopedCopy } from '#plugins/index.ts';

type ExcerptsByName = ReadonlyMap<string, readonly ExcerptId[]>;
/** What observation looks up for one plugin under the scope of one harness. */
export interface ExcerptIndex {
	/** The excerpts that the scope lists by the path of their file. A surface file has none. */
	readonly excerpts: ExcerptsByName;
	/** The excerpts that the harness loads without a path with how it loads them. */
	readonly activations: ReadonlyMap<ExcerptId, Activation>;
	/** The excerpts of every file that running each declared program can read. */
	readonly programs: ExcerptsByName;
	/** The excerpts of every file that the hooks of each event can read. */
	readonly events: ExcerptsByName;
}

/** A plugin that a session loaded. Its scope and its index are those of the harness of the session. */
export interface SessionPlugin {
	readonly name: string;
	/** The POSIX path of the plugin root below the copy, `+plugins/`, such as `plugins/tracker`. */
	readonly copy: string;
	readonly trie: PathTrie;
	readonly scope: Pick<ResolvedScope, 'roots' | 'code'>;
	readonly index: ExcerptIndex;
}

/** A copy of a plugin with its plugin scope for the harness. Observation finds its files through the trie and their excerpts through the index. */
export interface ObservedCopy extends ScopedCopy {
	readonly trie: PathTrie;
	readonly index: ExcerptIndex;
}

/** The plugins of one harness by name with the lookups that all of its Sessions share. */
export function observedCopies(plugins: ReadonlyMap<string, ScopedCopy>) {
	return new Map(
		plugins.entries().map(([name, copy]) => {
			const trie = pathTrieOf(copy.files);
			const index = excerptIndexOf(name, copy.scope);
			return [name, { ...copy, trie, index } satisfies ObservedCopy];
		}),
	);
}

export type { CausedPessimization, UncausedPessimization } from '@ascendo/reporter';
export type { Cause, Disclosure, Pessimization, PessimizationReason };

/** What a session observed of its plugins. */
export interface Observed {
	/** The plugins that the session observed whole. */
	readonly whole: ReadonlySet<string>;
	readonly excerpts: ReadonlySet<ExcerptId>;
	readonly pessimized: readonly Pessimization[];
	readonly disclosed: readonly Disclosure[];
}

/** The lookups of observation for one plugin under one scope. */
export function excerptIndexOf(
	plugin: string,
	{ excerpts, code }: Pick<ResolvedScope, 'excerpts' | 'code'>,
) {
	const byPath = new Map<string, ExcerptId[]>();
	const activations = new Map<ExcerptId, Activation>();
	for (const { path, part, activation } of excerpts) {
		const id = `${plugin}:${part}:${path}` as const;

		if (typeof activation !== 'undefined') {
			activations.set(id, activation);
			// The chain key covers a surface excerpt. A mention of it observes nothing.
			if (activation.surface) continue;
		}
		byPath.getOrInsertComputed(path, () => []).push(id);
	}

	const { closures, events } = code ?? {};
	return {
		excerpts: byPath,
		activations,
		programs: excerptsOf(closures),
		events: excerptsOf(events),
	} satisfies ExcerptIndex;

	/** The code of an opaque plugin reaches nothing that a session could observe apart. */
	function excerptsOf(reaches?: ReadonlyMap<string, ReadonlySet<string>>) {
		return new Map(
			reaches?.entries().map(([key, reached]) => [
				key,
				// A surface file has no excerpt to observe.
				reached.values().reduce<ExcerptId[]>((excerpts, path) => {
					const ids = byPath.get(path);
					if (typeof ids !== 'undefined') excerpts.push(...ids);
					return excerpts;
				}, []),
			]),
		);
	}
}

/** What the Harness tells of the session besides its records. */
interface FinishedSession extends Pick<AgentOutcome, 'invoked' | 'unmapped'> {
	readonly gaps: readonly EvidenceGap[];
}

/**
 * Finds the excerpts and the whole plugins that a session observed. Those are the excerpts that its
 * harness loaded and the files that its records spell after a root of a plugin. Whatever the session
 * reached in a way that names no excerpt makes a plugin whole. A declared script observes what it reads
 * with a disclosure.
 */
export class SessionObserver {
	readonly #tally: Tally;
	readonly #calls: CallNames;
	/** A prompt can name a file. It runs no program. */
	readonly #prompts: CallNames;
	readonly #outputs: Markers;
	/** The records hold placeholders for the roots of the plugins and for the names of the machine. */
	readonly #restore: PathMap;
	/** A record can hide any path. */
	#opaque = false;

	/** `restore` gives a stored text the names of the machine back. */
	constructor(plugins: readonly SessionPlugin[], restore: PathMap) {
		this.#tally = new Tally(plugins);
		const { calls: markers, outputs } = markersOf(
			plugins.map(({ name, copy, trie, scope: { roots } }) => ({
				name,
				trie,
				roots: [copyRoot(copy), ...roots],
			})),
		);
		this.#outputs = outputs;
		this.#prompts = { markers, programs: [] };
		this.#calls = { markers, programs: programsOf(plugins) };
		const copies = restoringPlugins(
			new Map(plugins.values().map(({ name, copy }) => [name, `${COPY_MARKER}${copy}`])),
		);
		this.#restore = text => copies(restore(text));
	}

	add(record: SessionRecord) {
		switch (record.kind) {
			case 'request':
				this.#addCall(record.input);
				return;
			case 'hidden':
				this.#addCall(record.input);
				for (const text of textsIn(record.output)) this.#addOutput(text);
				return;
			case 'hook':
				this.#tally.hook(record.event);
				return;
			case 'completion': {
				const { input, output, truncated } = record;
				if (typeof input !== 'undefined') this.#addCall(input);
				this.#opaque ||= truncated === true;
				if (typeof output === 'undefined') return;
				for (const part of output) {
					switch (part.type) {
						case 'text':
							this.#addOutput(part.text);
							break;
						case 'structured':
							for (const text of textsIn(part.value)) this.#addOutput(text);
							break;
						case 'opaque':
							this.#opaque = true;
							break;
						case 'blob':
							break;
					}
				}
				return;
			}
			case 'content': {
				const { content, prompt, sender } = record;
				if (content.type !== 'text') return;
				// A harness can attach the files that a prompt names.
				if (prompt === true) this.#addCall(content.text, this.#prompts);
				else if (typeof sender === 'string') this.#addOutput(content.text);
				break;
			}
			// The chain key covers what the harness lists of a plugin.
			case 'system':
			case 'thread':
			case 'compaction':
		}
	}

	finish({ invoked, unmapped, gaps }: FinishedSession) {
		if (this.#opaque || gaps.some(gap => hidesAgent(gap))) return this.#tally.opaque();

		if (unmapped === true) {
			this.#tally.pessimizeAll(plugin => ({ plugin, reason: 'unmapped' }));
		}
		for (const { excerpt } of invoked) {
			if (typeof excerpt !== 'undefined') this.#tally.load(excerpt);
		}
		return this.#tally.observed();
	}

	/** Each value of the input is one text. */
	#addCall(input: unknown, names = this.#calls) {
		for (const { mention, text } of mentionsInCall(textsIn(input), names, this.#restore)) {
			this.#tally.attribute(mention, { kind: 'call', text });
		}
	}

	/**
	 * Each line of an output is one text. A printed path ends at its line. A `..` on a later line climbs
	 * from no marker. A line that spells no marker and holds no escape mentions nothing. Only the other
	 * lines are texts.
	 */
	#addOutput(output: string) {
		const marked = markedLines(normalizeText(this.#restore(output)), this.#outputs.keys());
		if (marked.size === 0 && !output.includes('%')) return;

		let index = 0;
		for (const { line } of linesOf(output)) {
			if (marked.has(index) || line.includes('%')) {
				const cause = { kind: 'output', text: line } satisfies Cause;
				for (const mention of mentionsOf(this.#restore(line), this.#outputs)) {
					this.#tally.attribute(mention, cause);
				}
			}
			++index;
		}
	}
}

/** The programs that a call can run by name. No name matters when the chain key covers every file. */
function programsOf(plugins: Iterable<SessionPlugin>) {
	const programs: Program[] = [];
	for (const { name, scope } of plugins) {
		if (scope.code === null) return [];
		for (const path of scope.code.programs) programs.push(programOf(name, path));
	}
	return programs;
}

/** Every string of a JSON value with the keys of its objects. */
function* textsIn(value: unknown): Generator<string> {
	if (typeof value === 'string') {
		yield value;
	} else if (Array.isArray(value)) {
		for (const item of value) yield* textsIn(item);
	} else if (typeof value === 'object' && value !== null) {
		for (const [key, item] of Object.entries(value)) {
			yield key;
			yield* textsIn(item);
		}
	}
}

/** Nothing tells what the agent of such a gap did. */
function hidesAgent({ kind }: EvidenceGap) {
	switch (kind) {
		case 'missing-transcript':
		case 'unknown-history-boundary':
			return true;
		// The records of these agents are still there. A session without a main agent never started.
		case 'missing-main-agent':
		case 'unknown-agent':
		case 'unlinked-transcript':
			return false;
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
	/** The excerpts that the harness loaded. A mention observes an excerpt without its includes. */
	readonly #loaded = new Set<ExcerptId>();
	readonly #names: readonly string[];
	readonly #indexes: ReadonlyMap<string, ExcerptIndex>;
	readonly #whole = new Set<string>();
	readonly #pessimized: Pessimization[] = [];
	readonly #disclosed: Disclosure[] = [];
	/** The causes of each reason of each plugin that pessimized it. */
	readonly #seen = new Map<string, Map<PessimizationReason, CauseTexts>>();
	/** The scripts of each cause of each plugin that disclosed them, joined by NUL. */
	readonly #disclosures = new Map<string, Map<Cause['kind'], Map<string, Set<string>>>>();
	/**
	 * Whether a plugin of the session is opaque. The chain key then holds the full digest of every
	 * plugin of the session. A declaration narrows nothing.
	 */
	readonly #opaque: boolean;
	/** The plugins whose code ran without a call. The reuse trusts their declarations. */
	readonly #hooked = new Set<string>();

	constructor(plugins: readonly SessionPlugin[]) {
		this.#names = plugins.map(({ name }) => name);
		this.#indexes = new Map(plugins.values().map(({ name, index }) => [name, index]));
		this.#opaque = plugins.some(({ scope: { code } }) => code === null);
		if (this.#opaque) return;
		for (const { name, scope } of plugins) {
			if (scope.code?.resident === true) this.#hooked.add(name);
		}
	}

	/** The hooks of the event ran. A chain key with full digests covers whatever they read. */
	hook(event: string) {
		if (this.#opaque) return;
		for (const [plugin, { events }] of this.#indexes) {
			const reached = events.get(event);
			if (typeof reached === 'undefined') continue;
			this.#hooked.add(plugin);
			for (const id of reached) this.#excerpts.add(id);
		}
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
			disclosed: [
				...this.#hooked.values().map(plugin => ({ plugin, reason: 'hooks' as const })),
				...this.#disclosed,
			].filter(({ plugin }) => !this.#whole.has(plugin)),
		} satisfies Observed;
	}

	/**
	 * An inert file observes its excerpts. A surface file observes nothing. A script that
	 * `dangerouslyDeclaredReads` declares observes what it reads with a disclosure. Any other script can read any
	 * plugin. An unnamed mention names a directory, a glob, or a variable, whose reads observation
	 * cannot tell.
	 */
	attribute(mention: Mention, cause: Cause) {
		switch (mention.type) {
			case 'unexplained':
				this.pessimizeAll(plugin => ({ plugin, reason: 'unexplained', cause }));
				return;
			case 'unnamed':
				this.pessimize({ plugin: mention.plugin, reason: 'unexplained', cause });
				return;
			case 'named': {
				const { plugin, files } = mention;
				const index = this.#indexes.get(plugin);
				if (typeof index === 'undefined') {
					throw new TypeError(
						`The session mentioned the plugin \`${plugin}\`. The session did not load it.`,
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

					const reached = index.programs.get(file);
					if (this.#opaque || typeof reached === 'undefined') {
						undeclared = true;
						continue;
					}
					declared.push(file);
					for (const id of reached) this.#excerpts.add(id);
				}

				if (undeclared) {
					this.pessimizeAll(name => ({ plugin: name, reason: 'file', cause }));
				} else if (declared.length > 0) {
					this.#disclose({ plugin, reason: 'script', files: declared, cause });
				}
			}
		}
	}

	/**
	 * Observes an excerpt that the harness loaded and every excerpt that it includes. An agent preloads
	 * skills this way. An excerpt that runs code makes every loaded plugin whole. A
	 * process can read the files of every plugin.
	 */
	load(excerpt: ExcerptId) {
		const pending = [excerpt];
		for (let id = pending.pop(); typeof id !== 'undefined'; id = pending.pop()) {
			if (this.#loaded.has(id)) continue;

			const plugin = id.slice(0, id.indexOf(':'));
			const activation = this.#indexes.get(plugin)?.activations.get(id);
			if (typeof activation === 'undefined') {
				throw new TypeError(`The session loaded \`${id}\`. No loaded plugin invokes it.`);
			}

			this.#loaded.add(id);
			this.#excerpts.add(id);
			pending.push(...activation.includes.map(key => `${plugin}:${key}` as const));
			if (activation.executes) {
				this.pessimizeAll(name => ({ plugin: name, reason: 'executes' }));
			}
		}
	}

	/** Nothing that the session named counts when another part of it stays unknown. */
	opaque() {
		return {
			whole: new Set(this.#names),
			excerpts: new Set<ExcerptId>(),
			pessimized: this.#names.map(plugin => ({ plugin, reason: 'opaque' as const })),
			disclosed: [],
		} satisfies Observed;
	}

	/** The pessimization of each loaded plugin. */
	pessimizeAll(pessimizationOf: (plugin: string) => Pessimization) {
		for (const name of this.#names) this.pessimize(pessimizationOf(name));
	}

	pessimize(pessimization: Pessimization) {
		const { plugin } = pessimization;
		if (!this.#names.includes(plugin)) {
			throw new Error(
				`The session observed the plugin \`${plugin}\`. The session did not load it.`,
			);
		}
		this.#whole.add(plugin);
		if (this.#isNew(pessimization)) this.#pessimized.push(pessimization);
	}

	#disclose(disclosure: ScriptDisclosure) {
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
