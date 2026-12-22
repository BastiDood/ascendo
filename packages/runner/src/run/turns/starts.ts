import { Memo } from '@ascendo/adapter/memo';

import { caseChainKey, turnChainKey, worldStart, type Start, type TurnStart } from '#run/chain.ts';
import type { Case, Turn } from '#run/discover/index.ts';
import { canScore, neededScores } from '#run/grading.ts';
import type { Invocation } from '#run/invocation.ts';
import type { Chain, TurnJob } from '#run/plan/index.ts';
import { compareStarts, reusableSessions } from '#run/reuse.ts';
import type { StoredEntry } from '#run/store.ts';

/** What decides which stored sessions of one harness count. */
export type Keying = Pick<
	Invocation,
	| 'settings'
	| 'servers'
	| 'plugins'
	| 'starts'
	| 'digests'
	| 'store'
	| 'codeDigests'
	| 'judgeDigests'
>;

/** The recordings of one turn that continue one origin. */
type Select = (job: TurnJob<Turn>, origin: Start) => Promise<readonly StoredEntry[]>;

/** The stored recordings of each turn below those of the turns before it. */
export class Recordings {
	readonly #keying: Keying;
	readonly #select: Select;
	readonly #found: Memo<TurnJob<Turn>, Promise<readonly TurnStart[]>>;

	/** Without `select`, only the recordings count that hold and that this machine can check. */
	constructor(
		keying: Keying,
		select: Select = async (job, origin) => await recordingsBelow(keying, job, origin),
	) {
		this.#keying = keying;
		this.#select = select;
		this.#found = new Memo(async job => await this.#find(job));
	}

	async #find(job: TurnJob<Turn>) {
		const { turn, parent } = job;
		const origins: readonly Start[] =
			typeof parent === 'undefined'
				? [firstStart(this.#keying, turn)]
				: await this.of(parent);
		const found = await Promise.all(
			origins.map(async origin => {
				const entries = await this.#select(job, origin);
				return entries.map(entry => turnStart(job, origin, entry));
			}),
		);
		return found.flat().sort(({ entry: a }, { entry: b }) => compareStarts(a, b));
	}

	/** The stored sessions of the case below each recording of its turn. */
	async below(chain: Chain<Case>, turn: TurnJob<Turn>) {
		const starts = await this.of(turn);
		return await Promise.all(
			starts.map(async start => {
				const { runs, unscored } = await storedRuns(this.#keying, chain, start);
				return { start, runs, unscored };
			}),
		);
	}

	/** Every recording of the turn below every recording before it, the earliest first. */
	async of(job: TurnJob<Turn>) {
		return await this.#found.get(job);
	}
}

/** The recordings of the turn that continue one origin. */
export async function recordingsBelow(keying: Keying, job: TurnJob<Turn>, origin: Start) {
	const { store, digests } = keying;
	const needed = await neededScores(keying, job.turn);
	const chain = await store.load(turnChainKey(keying, job, origin));
	return reusableSessions(chain, digests, entry => canScore(entry, origin, needed));
}

/** How many sessions of the case count from this start. */
export async function storedRuns(keying: Keying, chain: Chain<Case>, start: Start) {
	const { store, digests } = keying;
	const needed = await neededScores(keying, chain.case);
	const holding = reusableSessions(await store.load(caseChainKey(keying, chain, start)), digests);
	const { length: runs } = holding.filter(entry => canScore(entry, start, needed));
	// Only the scores of the others are missing.
	return { runs, unscored: runs === 0 && holding.length > 0 };
}

/** The start of a turn that continues no turn. */
export function firstStart(
	{ starts }: Pick<Keying, 'starts'>,
	{ conversation, world }: Pick<Turn, 'conversation' | 'world'>,
) {
	return worldStart(starts, conversation, world);
}

export function turnStart(job: TurnJob<Turn>, origin: Start, entry: StoredEntry) {
	return {
		kind: 'turn',
		job,
		origin,
		entry,
		world: job.turn.world,
		digest: entry.id,
	} satisfies TurnStart;
}
