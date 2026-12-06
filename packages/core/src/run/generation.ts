/** The sessions of a chain that share one generation, in `sessions/<chain>/<number>/` or `turns/<chain>/<number>/`. */
export interface Generation {
	readonly chain: string;
	readonly number: number;
}

/** A staging directory (`<number>.staging-<uuid>`) is no generation. */
const GENERATION = /^[1-9]\d*$/v;

/** The generations among the names of the directories of a chain, in no order. */
export function generationsAmong(names: readonly string[]) {
	return names.flatMap(name => (GENERATION.test(name) ? [Number(name)] : []));
}

/**
 * The generation of a chain that an invocation uses: the highest stored one, or the one after it
 * with `--force`. A chain without one starts at generation 1. Every generation of a chain has the
 * same inputs until sessions record what they observed, so the highest one is as good as any.
 */
export function chooseGeneration(stored: readonly number[], force: boolean) {
	const highest = Math.max(0, ...stored);
	return force || highest === 0 ? highest + 1 : highest;
}
