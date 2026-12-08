import { z } from 'zod';

import { compareCodeUnits } from '#order.ts';

import type { Observed, Pessimization, PessimizationReason } from './observe/index.ts';
import type { PluginDigests } from './plugin/index.ts';

/** The sessions of a chain that share one generation, in `sessions/<chain>/<number>/` or `turns/<chain>/<number>/`. */
export interface Generation {
	readonly chain: string;
	readonly number: number;
}

/**
 * What a session observed, with the digest of each observation when it ran: each unit by its ID, and
 * each plugin that it observed whole by `<plugin>:*` with its full digest. `session.json` of an
 * attempt and `meta.json` of a recording hold it.
 */
export const ObservedDigests = z.strictObject({
	/** The plugins that the session observed whole, by name. */
	whole: z.array(z.string()).readonly(),
	units: z.record(z.string(), z.string()).readonly(),
});
export type ObservedDigests = z.infer<typeof ObservedDigests>;

/** Why a session observed a plugin whole. `session.json` of an attempt and `meta.json` of a recording hold it. */
export const StoredPessimization = z.strictObject({
	plugin: z.string(),
	reason: z.enum([
		'unexplained',
		'file',
		'executes',
		'opaque',
	]) satisfies z.ZodType<PessimizationReason>,
	/** The call or the line of output, which the store scrubs of the locations of the session. */
	call: z.string().exactOptional(),
}) satisfies z.ZodType<Pessimization>;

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
	/** `--force` starts a new generation. */
	readonly force: boolean;
	/** The completed attempts that a generation needs to be reused. */
	readonly minimum: number;
	/** The current digest of each observation by its ID (see `observationDigests`). */
	readonly digests: ReadonlyMap<string, string>;
}

/** A staging directory (`<number>.staging-<uuid>`) is no generation and no attempt. */
const NUMBER = /^[1-9]\d*$/v;

/** The file beside a generation that `--force` started: `<number>.forced`. */
const MARKER = '.forced';

/** An entry of a directory, as `readdir` lists it with its file types. */
export interface Entry {
	readonly name: string;
	readonly isDirectory: () => boolean;
}

/** The numbers of the numbered directories among the entries, such as attempts, in no order. */
export function* numbersAmong(entries: Iterable<Entry>) {
	for (const entry of entries) {
		if (entry.isDirectory() && NUMBER.test(entry.name)) yield Number(entry.name);
	}
}

/**
 * The generations among the entries of the directory of a chain, in no order, from the highest one
 * that `--force` started on, so that no later run undoes `--force`. A marker without its directory
 * is a forced generation that holds no attempt yet.
 */
export function generationsAmong(entries: Iterable<Entry>) {
	const generations = new Set<number>();
	let floor = 0;
	for (const entry of entries) {
		const { name } = entry;
		if (entry.isDirectory()) {
			if (NUMBER.test(name)) generations.add(Number(name));
		} else if (name.endsWith(MARKER)) {
			const number = name.slice(0, -MARKER.length);
			if (NUMBER.test(number)) {
				generations.add(Number(number));
				floor = Math.max(floor, Number(number));
			}
		}
	}
	return generations.values().filter(number => number >= floor);
}

/** The name of the marker beside a generation that `--force` started. */
export function forcedMarker(number: number) {
	return `${number.toString()}${MARKER}`;
}

/** A plugin with its name and its digests under its plugin scope for the harness of the invocation. */
interface DigestedPlugin {
	readonly name: string;
	readonly digests: Pick<PluginDigests, 'full' | 'units'>;
}

/** The current digest of each observation by its ID: every unit, and every plugin as a whole. */
export function observationDigests(plugins: Iterable<DigestedPlugin>) {
	const digests = new Map<string, string>();
	for (const { name, digests: own } of plugins) {
		digests.set(wholeOf(name), own.full);
		for (const [id, digest] of own.units) digests.set(id, digest);
	}
	return digests;
}

/** What a session observed, with the digests that its plugins have now, as the store keeps it. */
export function digestObserved(
	{ whole, units }: Pick<Observed, 'whole' | 'units'>,
	digests: ReadonlyMap<string, string>,
) {
	// Sorted, so that the same observations store the same record.
	const ids = [...whole.values().map(plugin => wholeOf(plugin)), ...units];
	return {
		whole: [...whole].sort(compareCodeUnits),
		units: Object.fromEntries(
			ids
				.sort(compareCodeUnits)
				.values()
				.map(id => [id, digestOf(digests, id)]),
		),
	} satisfies ObservedDigests;
}

/** The pseudo unit that stands for a plugin that a session observed whole. */
function wholeOf(plugin: string) {
	return `${plugin}:*`;
}

function digestOf(digests: ReadonlyMap<string, string>, id: string) {
	const digest = digests.get(id);
	if (typeof digest === 'undefined') {
		throw new TypeError(`The session observed ${id}, which no loaded plugin has.`);
	}
	return digest;
}

/** The chosen generation holds a completed attempt. Every observation of it holds now. */
interface Reused {
	readonly type: 'reused';
}

/**
 * The lookup found no stored attempt to compare with. That happens on the first run of a chain. It also
 * happens after a change of what its key covers or after a `--force` run that stopped before it stored
 * an attempt.
 */
interface NewChain {
	readonly type: 'new';
}

/** `--force` started the generation. */
interface Forced {
	readonly type: 'forced';
}

/** Every observation of the closest stored generation holds. It has too few completed attempts. */
interface Incomplete {
	readonly type: 'incomplete';
	readonly completed: number;
}

interface Changed {
	readonly type: 'changed';
	/** The IDs of the observations of the closest stored generation whose digest changed. `<plugin>:*` stands for a whole plugin. */
	readonly units: readonly [string, ...string[]];
}

/** No readable stored generation has an attempt. A stored generation has an attempt whose observations the store cannot read. */
interface Unreadable {
	readonly type: 'unreadable';
}

/** Why an invocation reused the stored attempts of a chain or ran them again. */
export type Reuse = Reused | NewChain | Forced | Incomplete | Changed | Unreadable;

/** The generation of a chain that an invocation uses. `reuse` says why. */
export interface ChosenGeneration {
	readonly number: number;
	readonly reuse: Reuse;
}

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
 * observation of every attempt, errored attempts included, has the same digest now, and when it holds
 * the minimum of completed attempts. The valid generation with the most completed attempts wins, the
 * lower number on a tie. Without one, or with `--force`, the chain starts the generation after the
 * highest one. `reuse` says why the invocation reuses the generation or runs its attempts again.
 */
export function chooseGeneration(
	stored: readonly StoredGeneration[],
	{ force, minimum, digests }: GenerationRule,
) {
	const next = Math.max(0, ...stored.values().map(({ number }) => number)) + 1;
	if (force) return { number: next, reuse: { type: 'forced' } } satisfies ChosenGeneration;

	const checked = stored.map(({ number, attempts }) =>
		checkGeneration(number, attempts, digests),
	);
	let best: { number: number; completed: number } | undefined;
	for (const generation of checked) {
		if (!generation.readable) continue;

		const { number, completed, changed } = generation;
		if (changed.length > 0 || completed < minimum) continue;

		const tied = completed === best?.completed;
		if (
			typeof best === 'undefined' ||
			completed > best.completed ||
			(tied && number < best.number)
		) {
			best = { number, completed };
		}
	}

	// A generation without a completed attempt reuses nothing, also when the minimum is zero.
	return typeof best !== 'undefined' && best.completed > 0
		? ({ number: best.number, reuse: { type: 'reused' } } satisfies ChosenGeneration)
		: ({ number: best?.number ?? next, reuse: rerunOf(checked) } satisfies ChosenGeneration);
}

function checkGeneration(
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

		for (const [id, digest] of Object.entries(observed.units)) {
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
		changed: [...changed].sort(compareCodeUnits),
	} satisfies CheckedGeneration;
}

/**
 * Why a chain runs its attempts again. The closest stored generation explains it. That is the one
 * with the fewest changed observations. A tie goes to the higher number. The last of a series of
 * edits then names only its own units. A generation without an attempt explains nothing.
 */
function rerunOf(checked: readonly CheckedGeneration[]) {
	let closest: { number: number; completed: number; changed: readonly string[] } | undefined;
	let unreadable = false;
	for (const generation of checked) {
		if (!generation.readable) {
			unreadable = true;
			continue;
		}
		if (generation.attempts === 0) continue;

		const { number, completed, changed } = generation;
		const tied = changed.length === closest?.changed.length;
		if (
			typeof closest === 'undefined' ||
			changed.length < closest.changed.length ||
			(tied && number > closest.number)
		) {
			closest = { number, completed, changed };
		}
	}

	if (typeof closest === 'undefined') {
		return unreadable
			? ({ type: 'unreadable' } satisfies Reuse)
			: ({ type: 'new' } satisfies Reuse);
	}
	const [first, ...rest] = closest.changed;
	return typeof first === 'undefined'
		? ({ type: 'incomplete', completed: closest.completed } satisfies Reuse)
		: ({ type: 'changed', units: [first, ...rest] } satisfies Reuse);
}
