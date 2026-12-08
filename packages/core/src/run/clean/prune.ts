import { join } from 'node:path';

import { chooseGeneration, type StoredGeneration } from '#run/generation.ts';
import type { Chain, PlannedCase, TurnJob, TurnOf } from '#run/plan/index.ts';

/** How `--aggressive` chooses the generation of a chain in use. */
interface ChoiceRule {
	/** The completed attempts that a generation needs to be reused. */
	readonly minimum: number;
	/** The current digest of each observation by its ID. */
	readonly digests: ReadonlyMap<string, string>;
}

/**
 * The stored generation that the next run of a chain in use reuses, which `--aggressive` keeps
 * alone. It is absent when no stored generation is valid.
 */
export function chosenGenerations<Stored extends StoredGeneration>(
	stored: readonly Stored[],
	{ minimum, digests }: ChoiceRule,
) {
	const { number } = chooseGeneration(stored, { force: false, minimum, digests });
	return stored.filter(generation => generation.number === number);
}

/** The directory of a chain in the store with its kind. */
export interface ListedChain {
	readonly kind: 'sessions' | 'turns';
	readonly directory: string;
}

/** An entry that `asc clean` deletes: a whole chain, or one generation of a chain in use. */
export interface StaleEntry {
	readonly kind: 'sessions' | 'turns';
	readonly entry: string;
	readonly whole: boolean;
}

/**
 * What `asc clean` deletes of the listed chains. A chain that the current suite does not use goes
 * as a whole. A chain in use loses each generation that it drops. By default, it drops none. A
 * generation that is invalid now becomes valid again when its plugin is reverted.
 */
export function* staleEntries(
	listed: Iterable<ListedChain>,
	dropped: ReadonlyMap<string, readonly number[]>,
) {
	for (const { kind, directory } of listed) {
		const own = dropped.get(directory);
		if (typeof own === 'undefined') {
			yield { kind, entry: directory, whole: true } satisfies StaleEntry;
			continue;
		}

		for (const number of own) {
			yield {
				kind,
				entry: join(directory, number.toString()),
				whole: false,
			} satisfies StaleEntry;
		}
	}
}

/** A turn with the turns and the chains of the cases that continue it. */
export interface TurnNode<Case extends PlannedCase> {
	readonly job: TurnJob<TurnOf<Case>>;
	readonly turns: TurnNode<Case>[];
	readonly cases: Chain<Case>[];
}

/**
 * The turns and the chains of the cases in the order that their keys depend on each other. A turn
 * that continues no turn and a case that continues no turn start from their world. Every other turn
 * and case starts from a recording of the turn that it continues.
 */
export function turnTreeOf<Case extends PlannedCase>(chains: readonly Chain<Case>[]) {
	const roots = new Set<TurnNode<Case>>();
	const starting: Chain<Case>[] = [];
	const nodes = new Map<TurnJob<TurnOf<Case>>, TurnNode<Case>>();

	for (const chain of chains) {
		const { turn } = chain;
		if (typeof turn === 'undefined') {
			starting.push(chain);
			continue;
		}

		let node = nodes.getOrInsertComputed(turn, job => ({ job, turns: [], cases: [] }));
		node.cases.push(chain);
		// Each turn joins its parent once. Its ancestors then joined theirs already.
		let { parent } = node.job;
		while (typeof parent !== 'undefined') {
			const above = nodes.getOrInsertComputed(parent, job => ({ job, turns: [], cases: [] }));
			if (above.turns.includes(node)) break;
			above.turns.push(node);
			node = above;
			({ parent } = node.job);
		}
		if (typeof parent === 'undefined') roots.add(node);
	}
	return { roots, starting };
}
