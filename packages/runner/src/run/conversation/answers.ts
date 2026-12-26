/**
 * Answers about Sessions that take time to get. Each question is asked once. `known` tells what the
 * decision needs of an answer from the moment it is there.
 */
export class Answers<Answer, Fact> {
	readonly #asked = new Map<string, Promise<Answer>>();
	readonly #known = new Map<string, Fact>();
	/** By the ID of the Session. */
	readonly known: ReadonlyMap<string, Fact> = this.#known;
	readonly #factOf: (answer: Answer) => Fact;

	constructor(factOf: (answer: Answer) => Fact) {
		this.#factOf = factOf;
	}

	/** Concurrent callers share the answer or its failure. */
	async ask(id: string, find: () => Promise<Answer>) {
		return await this.#asked.getOrInsertComputed(id, async () => {
			const answer = await find();
			this.#known.set(id, this.#factOf(answer));
			return answer;
		});
	}

	/** Absent when nobody asked. */
	async get(id: string) {
		return await this.#asked.get(id);
	}
}
