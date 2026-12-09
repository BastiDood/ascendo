/** One grant of the lock of a chain and what its first holder read after it. */
interface Grant<Value> {
	readonly lock: Disposable;
	readonly value: Value;
}

/** The jobs of this process that hold one chain and the grant that they share. */
interface Holds<Value> {
	holders: number;
	readonly grant: Promise<Grant<Value>>;
}

/**
 * The lock of each chain that the jobs of this process work on, with one connection for each chain.
 * Jobs of one chain that overlap share one grant and the value that it read. The last job that
 * leaves releases the lock. The next job thus waits for a new grant. It then reads the chain again:
 * another process can have changed it in between.
 */
export class ChainLocks<Value> {
	readonly #lock: (chain: string) => Promise<Disposable>;
	readonly #holds = new Map<string, Holds<Value>>();
	readonly #last = new Map<string, Value>();

	/** `lock` waits for the lock of a chain. */
	constructor(lock: (chain: string) => Promise<Disposable>) {
		this.#lock = lock;
	}

	/**
	 * Holds the chain until disposal. A new grant calls `read` with what the last grant of the chain
	 * read. A job that joins a grant reads nothing.
	 */
	async hold(chain: string, read: (last: Value | undefined) => Promise<Value>) {
		const holds = this.#holds.getOrInsertComputed(chain, own => ({
			holders: 0,
			grant: this.#grant(own, read),
		}));
		++holds.holders;
		try {
			const { lock, value } = await holds.grant;
			return {
				value,
				[Symbol.dispose]: () => {
					if (this.#leave(chain, holds)) lock[Symbol.dispose]();
				},
			};
		} catch (error) {
			// A failed grant holds no lock. The next job of the chain requests a new one.
			this.#leave(chain, holds);
			throw error;
		}
	}

	/** What the last grant of the chain read. */
	last(chain: string) {
		return this.#last.get(chain);
	}

	/** What the last grant of each chain read. */
	values() {
		return this.#last.values();
	}

	async #grant(chain: string, read: (last: Value | undefined) => Promise<Value>) {
		using guard = new DisposableStack();
		const lock = guard.use(await this.#lock(chain));
		const value = await read(this.#last.get(chain));
		this.#last.set(chain, value);
		guard.move();
		return { lock, value } satisfies Grant<Value>;
	}

	/** Whether the job was the last holder of the chain. */
	#leave(chain: string, holds: Holds<Value>) {
		if (--holds.holders > 0) return false;

		this.#holds.delete(chain);
		return true;
	}
}
