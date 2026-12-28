import { linesOf } from '@ascendo/adapter/lines';
import { restoringPlugins, type PathMap } from '@ascendo/adapter/locations';
import type { EvidenceGap } from '@ascendo/core';
import type { AgentOutcome, ExcerptId, SessionRecord } from '@ascendo/core/harness';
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
import {
	isInert,
	locationOf,
	readsOf,
	type Dependencies,
	type ResolvedScope,
	type ScopedCopy,
} from '#plugins/index.ts';

/** A plugin that a session loaded. Its scope and its dependencies are those of the harness of the session. */
export interface SessionPlugin {
	readonly name: string;
	/** The POSIX path of the plugin root below the copy, `+plugins/`, such as `plugins/tracker`. */
	readonly copy: string;
	readonly trie: PathTrie;
	readonly scope: Pick<ResolvedScope, 'roots' | 'code'>;
	readonly dependencies: Dependencies;
}

/** A copy of a plugin with its plugin scope for the harness. Observation finds its files through the trie. */
export interface ObservedCopy extends ScopedCopy {
	readonly trie: PathTrie;
}

/** The plugins of one harness by name with the tries that all of its Sessions share. */
export function observedCopies(plugins: ReadonlyMap<string, ScopedCopy>) {
	return new Map(
		plugins
			.entries()
			.map(([name, copy]) => [
				name,
				{ ...copy, trie: pathTrieOf(copy.files) } satisfies ObservedCopy,
			]),
	);
}

export type { CausedPessimization, UncausedPessimization } from '@ascendo/reporter';
export type { Cause, Disclosure, Pessimization, PessimizationReason };

type Names = ReadonlySet<string>;
type ExcerptIds = ReadonlySet<ExcerptId>;

/** What a session observed of its plugins. */
export interface Observed {
	/** The plugins that the session observed whole. */
	readonly whole: Names;
	/** The IDs of the on-demand excerpts that it could have read. */
	readonly dependencies: ExcerptIds;
	/** The on-demand files that a call names and that no name invokes. A path proves no read. */
	readonly named: ExcerptIds;
	readonly pessimized: readonly Pessimization[];
	readonly disclosed: readonly Disclosure[];
}

/** What the Harness tells of the session besides its records. */
interface FinishedSession extends Pick<AgentOutcome, 'invoked' | 'unmapped' | 'unrecorded'> {
	readonly gaps: readonly EvidenceGap[];
}

/**
 * Finds the dependencies and the whole plugins that a session observed. Those are the ones that its
 * harness loaded and those of the files that its records spell after a root of a plugin. Whatever the
 * session reached in a way that names no file makes a plugin whole. A declared script observes what it reads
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
			plugins.values().map(({ name, copy, trie, scope: { roots } }) => ({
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
				if (record.relays !== true) this.#addCall(record.input);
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
				if (prompt === true) this.#addPrompt(content.text);
				else if (typeof sender === 'string') this.#addOutput(content.text);
				break;
			}
			// The chain key covers what the harness lists of a plugin.
			case 'system':
			case 'thread':
			case 'compaction':
		}
	}

	finish({ invoked, unmapped, unrecorded, gaps }: FinishedSession) {
		if (this.#opaque || unrecorded === true || gaps.some(gap => hidesAgent(gap))) {
			return this.#tally.opaque();
		}

		if (unmapped === true) {
			this.#tally.pessimizeAll(plugin => ({ plugin, reason: 'unmapped' }));
		}
		for (const { excerpt } of invoked) {
			if (typeof excerpt !== 'undefined') this.#tally.load(excerpt);
		}
		return this.#tally.observed();
	}

	#addPrompt(prompt: string) {
		for (const { mention, text } of mentionsInCall([prompt], this.#prompts, this.#restore)) {
			this.#tally.attribute(mention, { kind: 'call', text });
		}
	}

	/** Each value of the input is one text. */
	#addCall(input: unknown) {
		for (const { mention, text } of mentionsInCall(
			textsIn(input),
			this.#calls,
			this.#restore,
		)) {
			this.#tally.attribute(mention, { kind: 'call', text });
			this.#tally.name(mention);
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
	readonly #observed = new Set<ExcerptId>();
	/** The files that the calls name. */
	readonly #named = new Set<ExcerptId>();
	readonly #names: readonly string[];
	readonly #dependencies: ReadonlyMap<string, Dependencies>;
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
		this.#dependencies = new Map(
			plugins.values().map(({ name, dependencies }) => [name, dependencies]),
		);
		this.#opaque = plugins.some(({ scope: { code } }) => code === null);
		if (this.#opaque) return;
		for (const { name, scope } of plugins) {
			if (scope.code?.resident === true) this.#hooked.add(name);
		}
	}

	/** The hooks of the event ran. A chain key with full digests covers whatever they read. */
	hook(event: string) {
		if (this.#opaque) return;
		for (const [plugin, { events }] of this.#dependencies) {
			const reached = events.get(event);
			if (typeof reached === 'undefined') continue;
			this.#hooked.add(plugin);
			for (const id of reached) this.#observed.add(id);
		}
	}

	/**
	 * The full digest of a whole plugin covers each of its files. Its reuse trusts no declaration. Its
	 * dependencies and its disclosures are left out.
	 */
	observed() {
		return {
			whole: this.#whole,
			named: this.#named,
			dependencies: new Set(
				this.#observed.values().filter(id => {
					const { plugin } = locationOf(id);
					return !this.#whole.has(plugin);
				}),
			),
			pessimized: this.#pessimized,
			disclosed: [
				...this.#hooked.values().map(plugin => ({ plugin, reason: 'hooks' as const })),
				...this.#disclosed,
			].filter(({ plugin }) => !this.#whole.has(plugin)),
		} satisfies Observed;
	}

	/**
	 * An inert file observes its on-demand excerpts. A surface file observes nothing. A script that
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
				const dependencies = this.#dependenciesOf(plugin);
				const declared: string[] = [];
				let undeclared = false;
				for (const file of files) {
					const reached = readsOf(file, dependencies);
					const runs = !isInert(file);
					if (typeof reached === 'undefined' || (runs && this.#opaque)) {
						undeclared = true;
						continue;
					}
					if (runs) declared.push(file);
					for (const id of reached) this.#observed.add(id);
				}

				if (undeclared) {
					this.pessimizeAll(name => ({ plugin: name, reason: 'file', cause }));
				} else if (declared.length > 0) {
					this.#disclose({ plugin, reason: 'script', files: declared, cause });
				}
				break;
			}
			// No file has a strayed path. The `..` beside a spelled one already made every plugin whole.
			case 'strayed':
			case 'spelled':
		}
	}

	/** Keeps the files that a call spells. A name invokes the others. */
	name(mention: Mention) {
		switch (mention.type) {
			case 'unexplained':
			case 'unnamed':
			case 'strayed':
				return;
			case 'named':
			case 'spelled': {
				const { plugin, spelled } = mention;
				const { files } = this.#dependenciesOf(plugin);
				for (const path of spelled) {
					const id = files.get(path);
					if (typeof id !== 'undefined') this.#named.add(id);
				}
			}
		}
	}

	#dependenciesOf(plugin: string) {
		const dependencies = this.#dependencies.get(plugin);
		if (typeof dependencies !== 'undefined') return dependencies;
		throw new TypeError(
			`The session mentioned the plugin \`${plugin}\`. The session did not load it.`,
		);
	}

	/**
	 * Observes an excerpt that the harness loaded with everything that it includes. An agent preloads
	 * skills this way. An excerpt that runs code makes every loaded plugin whole. A process can read the
	 * files of every plugin.
	 */
	load(excerpt: ExcerptId) {
		const { plugin } = locationOf(excerpt);
		const loaded = this.#dependencies.get(plugin)?.byExcerpt.get(excerpt);
		if (typeof loaded === 'undefined') {
			throw new TypeError(`The session loaded \`${excerpt}\`. No loaded plugin invokes it.`);
		}

		for (const id of loaded.dependencies) this.#observed.add(id);

		if (loaded.executes) this.pessimizeAll(name => ({ plugin: name, reason: 'executes' }));
	}

	/** No single dependency counts when another part of the session stays unknown. A named file stays named. */
	opaque() {
		return {
			whole: new Set(this.#names),
			named: this.#named,
			dependencies: new Set<ExcerptId>(),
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
