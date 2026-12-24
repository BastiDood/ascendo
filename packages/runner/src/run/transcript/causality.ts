import type { Horizon } from '@ascendo/core';

/** The last known step of each agent by its ID. */
type Known = ReadonlyMap<string, number>;

/** A point where an agent let another one know what it knew. */
interface Release {
	known: Known;
	/** Null when the harness does not tell who gets it. */
	readonly to: string | null;
	/** The agent ended here. Nothing of it is still running. */
	readonly ended: boolean;
}

const NONE: readonly Horizon[] = [];

/**
 * Follows what each agent can know of the others. Agents synchronize only when one starts another one,
 * when one ends, or when one sends a message. The caller reports all of them in one order that never puts
 * the receipt of a message before its sending.
 */
export class Causality {
	readonly #known = new Map<string, Map<string, number>>();
	readonly #releases = new Map<string, Release[]>();
	/** The next release of each sender for each receiver. */
	readonly #next = new Map<string, Map<string, number>>();
	readonly #horizons = new Map<string, Horizon[]>();

	/** The step `order` of the parent started the child. */
	start(parentId: string, childId: string, order: number) {
		this.#learn(childId, this.#knownAt(parentId, order), 0);
	}

	/** The agent sent a message at the step `order`. */
	send(agentId: string, order: number, to: string | null) {
		const known = this.#knownAt(agentId, order);
		this.#releasesOf(agentId).push({ known, to, ended: false });
	}

	/** The final answer of the agent. It can be the last thing that tells of its end. */
	answer(agentId: string, order: number) {
		const known = this.#knownAt(agentId, order);
		this.#releasesOf(agentId).push({ known, to: null, ended: true });
	}

	/** The harness ended the agent. Its final answer already released the same end. */
	end(agentId: string, order: number) {
		const releases = this.#releasesOf(agentId);
		const known = this.#knownAt(agentId, order);
		const last = releases.at(-1);
		if (last?.ended === true) last.known = known;
		else releases.push({ known, to: null, ended: true });
	}

	/**
	 * The agent got a message. Messages of one sender arrive in their order. The n-th one therefore came from
	 * the n-th release for this agent or from a later one. The agent learns only what the n-th one knew.
	 */
	receive(agentId: string, senderId: string, order: number) {
		const releases = this.#releasesOf(senderId);
		const next = this.#nextOf(agentId);
		const start = next.get(senderId) ?? 0;
		const index = releases.findIndex(
			({ to }, at) => at >= start && (to === null || to === agentId),
		);
		this.#take(agentId, senderId, { index, order });
	}

	/** The agent learned that the child ended. It then knows everything that the child did until then. */
	join(agentId: string, childId: string, order: number) {
		const index = this.#releasesOf(childId).findLastIndex(({ ended }) => ended);
		this.#take(agentId, childId, { index, order });
	}

	horizonsOf(agentId: string) {
		return this.#horizons.get(agentId) ?? NONE;
	}

	#take(agentId: string, senderId: string, { index, order }: Taken) {
		const releases = this.#releasesOf(senderId);
		const release = releases[index];
		if (typeof release === 'undefined') return;

		const next = this.#nextOf(agentId);
		const start = next.get(senderId) ?? 0;
		if (index < start) return;
		next.set(senderId, index + 1);
		this.#learn(agentId, release.known, order);
	}

	#releasesOf(agentId: string) {
		return this.#releases.getOrInsertComputed(agentId, () => []);
	}

	#nextOf(agentId: string) {
		return this.#next.getOrInsertComputed(agentId, () => new Map<string, number>());
	}

	#knownAt(agentId: string, order: number) {
		return new Map(this.#known.get(agentId)).set(agentId, order);
	}

	#learn(agentId: string, news: Known, order: number) {
		const known = this.#known.getOrInsertComputed(agentId, () => new Map<string, number>());
		for (const [id, last] of news) {
			if (id === agentId) continue;

			const previous = known.get(id) ?? 0;
			if (last > previous) known.set(id, last);
		}

		this.#horizons
			.getOrInsertComputed(agentId, () => [])
			.push({ order, agents: Object.fromEntries(known) });
	}
}

/** The release that a receiver took and the step at which it did. */
interface Taken {
	readonly index: number;
	readonly order: number;
}
