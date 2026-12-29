import type { Role } from '@ascendo/reporter';
import { fsum } from 'd3-array';

/** A Verdict holds once its evidence reaches this value. Chance alone reaches it in at most 1 of 40 comparisons. */
export const DECISIVE = 40;

/** One size of the effect that the evidence looks for and its share of the evidence. */
interface Stake {
	/** A larger stake proves a large effect sooner. A smaller one proves a small effect at all. */
	readonly size: number;
	readonly share: number;
}

/** The share of the smaller stakes. Without them, no number of Attempts could prove a small effect. */
const SMALL_SHARE = 0.01;
const SMALL_STAKES = 6;

const TARGET_STAKES = withSmallStakes([
	{ size: 0.3, share: 0.1 },
	{ size: 0.6, share: 0.2 },
	{ size: 0.9, share: 0.7 },
]).toArray();

const CANARY_GAIN_STAKES = withSmallStakes([
	{ size: 0.4, share: 0.05 },
	{ size: 0.7, share: 0.1 },
	{ size: 0.9, share: 0.15 },
	{ size: 1, share: 0.7 },
]).toArray();

const CANARY_LOSS_STAKES = withSmallStakes([
	{ size: 0.25, share: 0.1 },
	{ size: 0.6, share: 0.2 },
	{ size: 0.95, share: 0.7 },
]).toArray();

/** Adds the smaller stakes. They start at half the size of the first stake, which is the smallest. Each one has half the size and half the share of the one before. */
function* withSmallStakes(stakes: readonly [Stake, ...Stake[]]) {
	for (const { size, share } of stakes) yield { size, share: share * (1 - SMALL_SHARE) };

	let [{ size }] = stakes;
	let share = SMALL_SHARE;
	for (let left = SMALL_STAKES; left > 0; --left) {
		size /= 2;
		// The last one takes what is left so that the shares sum to 1.
		if (left > 1) share /= 2;
		yield { size, share } satisfies Stake;
	}
}

/** Whether the evidence is for a mean change above a bound or below it. */
export type Direction = 'above' | 'below';

/** What the size of a conversation does to its factor. */
export interface Weight {
	/** Its number of Cases relative to the mean base. The base is that number or the least base of the Role. */
	readonly weight: number;
	/** How far its base lies above the mean base relative to that mean. The sum over the Role is 0. */
	readonly excess: number;
}

/**
 * The evidence that the mean change lies on one side of `bound`. Each result multiplies it by a factor.
 * The mean of the expected factors of one Attempt is at most 1 when the mean change lies on the other
 * side. So is their expected product. The evidence thus reaches a high value by chance only rarely,
 * whatever the number of results and whenever someone reads it.
 */
export class Evidence {
	readonly #stakes: readonly Stake[];
	/** The logarithm of the product for each stake. */
	readonly #products: Float64Array;
	readonly #direction: Direction;
	readonly #bound: number;

	constructor(role: Role, direction: Direction, bound: number) {
		const stakes = stakesOf(role, direction);
		this.#stakes = stakes;
		this.#products = new Float64Array(stakes.length);
		this.#direction = direction;
		this.#bound = bound;
	}

	/** `change` is the mean change of the result times its `weight`. */
	add(change: number, { weight, excess }: Weight) {
		const gain =
			this.#direction === 'above'
				? (change - this.#bound * weight) / (1 + this.#bound)
				: (this.#bound * weight - change) / (1 - this.#bound);
		let index = 0;
		for (const { size } of this.#stakes) {
			// A rounding error could otherwise leave the domain of the logarithm.
			const factor = Math.log1p(Math.max(-1, size * gain + size ** 2 * excess));
			const product = this.#products[index] ?? 0;
			this.#products[index] = product + factor;
			++index;
		}
	}

	get value() {
		return this.repeated(1);
	}

	/** Project the same evidence through `count` repetitions without scheduling any Runs. */
	repeated(count: number) {
		return fsum(this.#stakes, ({ share }, index) => {
			const product = this.#products[index] ?? 0;
			return share * Math.exp(count * product);
		});
	}
}

/** Each Role looks for effects of other sizes. A healthy Canary changes nothing. */
function stakesOf(role: Role, direction: Direction): readonly Stake[] {
	switch (role) {
		case 'target':
			return TARGET_STAKES;
		case 'canary':
			return direction === 'above' ? CANARY_GAIN_STAKES : CANARY_LOSS_STAKES;
	}
}
