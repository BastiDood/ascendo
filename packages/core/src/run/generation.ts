import { z } from 'zod';

import { compareCodeUnits } from '#order.ts';

import type { Observed } from './observe/index.ts';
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

/** A plugin with its name and its digests under its plugin model for the harness of the invocation. */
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

/**
 * The generation of a chain that an invocation uses. A stored generation is valid when every
 * observation of every attempt, errored attempts included, has the same digest now, and when it holds
 * the minimum of completed attempts. The valid generation with the most completed attempts wins, the
 * lower number on a tie. Without one, or with `--force`, the chain starts the generation after the
 * highest one.
 */
export function chooseGeneration(
	stored: readonly StoredGeneration[],
	{ force, minimum, digests }: GenerationRule,
) {
	const highest = Math.max(0, ...stored.values().map(({ number }) => number));
	if (force) return highest + 1;

	// Any valid candidate beats the new generation.
	let best = { number: highest + 1, completed: -1 };
	for (const { number, attempts } of stored) {
		const completed = completedIfValid(attempts, digests);
		if (typeof completed === 'undefined' || completed < minimum) continue;

		const tied = completed === best.completed;
		if (completed > best.completed || (tied && number < best.number)) {
			best = { number, completed };
		}
	}
	return best.number;
}

/** The completed attempts of a generation whose every observation holds now; absent otherwise. */
function completedIfValid(attempts: Iterable<StoredAttempt>, digests: ReadonlyMap<string, string>) {
	let completed = 0;
	for (const { completed: own, observed } of attempts) {
		if (!holdsNow(observed, digests)) return;
		if (own) ++completed;
	}
	return completed;
}

/** Every observation has its digest now; an unreadable record holds nothing. */
function holdsNow(observed: ObservedDigests | undefined, digests: ReadonlyMap<string, string>) {
	return (
		typeof observed !== 'undefined' &&
		Object.entries(observed.units).every(([id, digest]) => digests.get(id) === digest)
	);
}
