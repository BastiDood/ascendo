/** Concurrent callers of one key share the pending promise. The work thus runs once. */
export class Memo<Key, Value> {
	readonly #values = new Map<Key, Value>();
	readonly #compute: (key: Key) => Value;

	constructor(compute: (key: Key) => Value) {
		this.#compute = compute;
	}

	get(key: Key) {
		const known = this.#values.get(key);
		if (typeof known !== 'undefined') return known;

		const value = this.#compute(key);
		this.#values.set(key, value);

		return value;
	}
}
