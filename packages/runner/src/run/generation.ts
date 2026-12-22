import { compareCodeUnits } from '@ascendo/adapter/order';
import type { ChosenGeneration, ObservedDigests, Reuse } from '@ascendo/reporter';
import { greatest, least } from 'd3-array';

import type { Condition } from './condition.ts';
import type { Observed } from './observe/index.ts';
import type { PluginDigests } from './plugin/index.ts';
import { FIRST_WAVE } from './wave.ts';

/**
 * A generation of the plugin condition needs the first wave to be reused, so that a reused case
 * carries at most the reuse bias of the first wave. The Baseline Condition
 * retains its partial Generations when all executed handlers still match.
 */
export function minimumAttemptsOf(condition: Condition) {
	switch (condition) {
		case 'baseline':
			return 0;
		case 'plugin':
			return FIRST_WAVE;
	}
}

/** The sessions of a chain that share one generation. They are in `sessions/<chain>/<number>/` or `turns/<chain>/<number>/`. */
export interface Generation {
	readonly chain: string;
	readonly number: number;
}

export {
	ObservedDigests,
	Pessimization as StoredPessimization,
	Disclosure as StoredDisclosure,
} from '@ascendo/reporter';

/** A stored attempt of a generation, or the recording of a turn. */
export interface StoredAttempt {
	/** It ended without an error, so that it counts toward the attempts of its generation. */
	readonly completed: boolean;
	/** Absent when its stored observations are unreadable, which leaves its generation invalid. */
	readonly observed?: ObservedDigests;
}

export interface StoredGeneration {
	readonly number: number;
	readonly attempts: Iterable<StoredAttempt>;
}

/** How an invocation chooses the generation of a chain. */
interface GenerationRule {
	/** `--refresh` deleted every stored generation, so that the chain starts at generation 1. */
	readonly force: boolean;
	/** The completed attempts that a generation needs to be reused. */
	readonly minimum: number;
	/** The current digest of each observation by its ID (see `observationDigests`). */
	readonly digests: ReadonlyMap<string, string>;
}

/** An entry of a directory as `readdir` lists it with its file types. */
export interface Entry {
	readonly name: string;
	readonly isDirectory: () => boolean;
}

/**
 * The numbers of the numbered directories among the entries, such as attempts. They come in no
 * order. The store names a generation or an attempt by its number as `String` writes it.
 */
export function* numbersAmong(entries: Iterable<Entry>) {
	for (const entry of entries) {
		const number = Number(entry.name);
		const numbered =
			Number.isSafeInteger(number) && number > 0 && String(number) === entry.name;
		if (entry.isDirectory() && numbered) yield number;
	}
}

/** A plugin with its name and its digests under its plugin scope for the harness of the invocation. */
interface DigestedPlugin {
	readonly name: string;
	readonly digests: Pick<PluginDigests, 'full' | 'excerpts'>;
}

/** Both Conditions can execute handlers. Only the Plugin Condition observes Plugins. */
export function observationDigests(
	plugins: Iterable<DigestedPlugin>,
	servers: Iterable<{ readonly handlers: ReadonlyMap<string, string> }>,
) {
	const digests = new Map<string, string>();
	for (const { name, digests: own } of plugins) {
		digests.set(wholeOf(name), own.full);
		for (const [id, digest] of own.excerpts) digests.set(id, digest);
	}

	for (const { handlers } of servers) {
		for (const [id, digest] of handlers) digests.set(id, digest);
	}
	return digests;
}

/** The Store checks all Session dependencies together when choosing a Generation. */
export function digestObserved(
	{ whole, excerpts }: Pick<Observed, 'whole' | 'excerpts'>,
	handlers: readonly string[],
	digests: ReadonlyMap<string, string>,
) {
	// Sorted, so that the same observations store the same record.
	const ids = [...whole.values().map(plugin => wholeOf(plugin)), ...excerpts, ...handlers];
	return {
		whole: whole.values().toArray().sort(compareCodeUnits),
		excerpts: Object.fromEntries(
			ids
				.sort(compareCodeUnits)
				.values()
				.map(id => [id, digestOf(digests, id)]),
		),
	} satisfies ObservedDigests;
}

/** The ID that stands for a plugin that a session observed whole. */
function wholeOf(plugin: string) {
	return `${plugin}:*`;
}

function digestOf(digests: ReadonlyMap<string, string>, id: string) {
	const digest = digests.get(id);
	if (typeof digest === 'undefined') {
		throw new TypeError(`The session observed \`${id}\`. It has no current digest.`);
	}
	return digest;
}

export type { Reuse, ChosenGeneration } from '@ascendo/reporter';

/** A stored generation whose every attempt has readable observations. It counts the attempts and lists the changed observations. */
interface ReadableGeneration {
	readonly number: number;
	readonly readable: true;
	readonly attempts: number;
	readonly completed: number;
	/** The IDs of the observations whose digest changed. They are in code unit order. */
	readonly changed: readonly string[];
}

/** An attempt of the generation has no observations that the store can read. The generation holds nothing. */
interface UnreadableGeneration {
	readonly number: number;
	readonly readable: false;
}

type CheckedGeneration = ReadableGeneration | UnreadableGeneration;

/**
 * The generation of a chain that an invocation uses. A stored generation is valid when every
 * observation of every attempt, errored attempts included, has the same digest now and when it holds
 * the minimum of completed attempts. The valid generation with the most completed attempts wins, the
 * lower number on a tie. Without one, the chain starts the generation after the highest one.
 * `--refresh` starts generation 1 after it deleted every stored generation. `reuse` says why the
 * invocation reuses the generation or runs its attempts again.
 */
export function chooseGeneration(
	stored: readonly StoredGeneration[],
	{ force, minimum, digests }: GenerationRule,
) {
	if (force) return { number: 1, reuse: { type: 'forced' } } satisfies ChosenGeneration;

	const next = Math.max(0, ...stored.values().map(({ number }) => number)) + 1;
	const checked = stored.map(({ number, attempts }) =>
		checkGeneration(number, attempts, digests),
	);
	// The most completed attempts win. A tie goes to the lower number.
	const best = greatest(
		checked.reduce<ReadableGeneration[]>((valid, generation) => {
			if (
				generation.readable &&
				generation.changed.length === 0 &&
				generation.completed >= minimum
			) {
				valid.push(generation);
			}
			return valid;
		}, []),
		({ completed: a, number: m }, { completed: b, number: n }) => (a === b ? n - m : a - b),
	);

	// A generation without a completed attempt reuses nothing, also when the minimum is zero.
	return typeof best !== 'undefined' && best.completed > 0
		? ({ number: best.number, reuse: { type: 'reused' } } satisfies ChosenGeneration)
		: ({ number: best?.number ?? next, reuse: rerunOf(checked) } satisfies ChosenGeneration);
}

export function checkGeneration(
	number: number,
	attempts: Iterable<StoredAttempt>,
	digests: ReadonlyMap<string, string>,
) {
	const changed = new Set<string>();
	let count = 0;
	let completed = 0;
	for (const { completed: own, observed } of attempts) {
		if (typeof observed === 'undefined') {
			return { number, readable: false } satisfies CheckedGeneration;
		}

		for (const [id, digest] of Object.entries(observed.excerpts)) {
			if (digests.get(id) !== digest) changed.add(id);
		}
		++count;
		if (own) ++completed;
	}
	return {
		number,
		readable: true,
		attempts: count,
		completed,
		changed: changed.values().toArray().sort(compareCodeUnits),
	} satisfies CheckedGeneration;
}

/**
 * Why a chain runs its attempts again. The closest stored generation explains it. That is the one
 * with the fewest changed observations. A tie goes to the higher number. The last of a series of
 * edits then names only its own excerpts. A generation without an attempt explains nothing.
 */
function rerunOf(checked: readonly CheckedGeneration[]) {
	const closest = least(
		checked.reduce<ReadableGeneration[]>((attempted, generation) => {
			if (generation.readable && generation.attempts > 0) attempted.push(generation);
			return attempted;
		}, []),
		({ changed: { length: a }, number: m }, { changed: { length: b }, number: n }) =>
			a === b ? n - m : a - b,
	);
	if (typeof closest === 'undefined') {
		return checked.every(({ readable }) => readable)
			? ({ type: 'new' } satisfies Reuse)
			: ({ type: 'unreadable' } satisfies Reuse);
	}

	const [first, ...rest] = closest.changed;
	return typeof first === 'undefined'
		? ({ type: 'incomplete', completed: closest.completed } satisfies Reuse)
		: ({ type: 'changed', excerpts: [first, ...rest] } satisfies Reuse);
}

/** The union of the observations of one plugin set, such as those of a session and the turns that it continues. */
export function unionOf(observations: readonly ObservedDigests[]) {
	return {
		whole: new Set(observations.flatMap(({ whole }) => whole))
			.values()
			.toArray()
			.sort(compareCodeUnits),
		excerpts: Object.fromEntries(
			observations
				.flatMap(({ excerpts }) => Object.entries(excerpts))
				.sort(([a], [b]) => compareCodeUnits(a, b)),
		),
	} satisfies ObservedDigests;
}
