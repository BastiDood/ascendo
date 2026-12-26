import { Memo } from '@ascendo/adapter/memo';

import {
	lastOf,
	reusableAttempts,
	StoredAttempts,
	type StoredAttempt,
} from '#run/attempts/index.ts';
import { keyMessages } from '#run/chain.ts';
import type { SourceDigest } from '#run/digest/index.ts';
import { tally } from '#run/grade/index.ts';
import type { Invocation } from '#run/invocation.ts';
import type { PlannedConversation } from '#run/plan/index.ts';
import { readResume } from '#run/resume.ts';
import type { StoredChain } from '#run/reuse.ts';
import { isBlocked, prepareMessages, type Message, type ScorePlan } from '#run/scores.ts';
import type { StartOrigin } from '#run/starts.ts';
import type { StoredEntry } from '#run/store.ts';
import { FIRST_WAVE } from '#run/wave.ts';

/** A harness with the conversations that `asc run full` of the selected cases would open. */
export interface Inspected extends Pick<
	Invocation,
	'agentSettings' | 'plugins' | 'digests' | 'store' | 'codeDigests' | 'judgeDigests'
> {
	readonly starts: ReadonlyMap<StartOrigin, SourceDigest>;
	readonly conversations: readonly PlannedConversation[];
	/** The exclusive checkout lock keeps the Store stable. One read of each chain thus serves every reader. */
	readonly stored: Memo<string, Promise<StoredChain<StoredEntry>>>;
	/** The current version of the harness. Only the listing needs it. */
	readonly version: () => Promise<string>;
}

/**
 * The cases that need a new session. A second wave depends on scores. The listing cannot predict
 * it. It also counts a Case whose blocking Grader has not scored a stored reply yet.
 */
export async function pendingCases(inspected: Inspected) {
	const cases = await Promise.all(
		inspected.conversations.map(async planned => {
			const pending = await isPending(inspected, planned);
			return pending ? [planned.case.id] : [];
		}),
	);
	return cases.flat();
}

/** Whether the First Wave of a conversation lacks an Attempt or a message of one. */
async function isPending(inspected: Inspected, planned: PlannedConversation) {
	const { digests, stored, store } = inspected;
	const keyed = keyMessages(inspected, planned);
	const chains = await Promise.all(keyed.map(async ({ key }) => await stored.get(key)));
	const messages = await prepareMessages(inspected, keyed);
	const { key } = lastOf(messages);
	const blocked = await store.loadBlocked(key);
	const attempts = new StoredAttempts({ messages, digests, chains, blocked });
	const facts = new StoredFacts(inspected, messages);
	const { current, resumable } = await attempts.select({
		resumeOf: async attempt => await facts.resumeOf(attempt),
		hasEnded: async attempt => await facts.hasEnded(attempt),
	});
	const first = [...current, ...resumable].slice(0, FIRST_WAVE);
	if (first.length < FIRST_WAVE) return true;

	const ended = await Promise.all(
		first
			.values()
			.filter(({ resume }) => typeof resume !== 'undefined')
			.map(async ({ attempt }) => await facts.hasEnded(attempt)),
	);
	return ended.includes(false);
}

/** What the Store alone tells about an Attempt. A missing score tells nothing. */
class StoredFacts {
	readonly #inspected: Inspected;
	readonly #messages: readonly Message[];
	readonly #ended = new Memo(
		async (attempt: StoredAttempt) => await hasBlocked(attempt, this.#messages.slice(0, -1)),
	);

	constructor(inspected: Inspected, messages: readonly Message[]) {
		this.#inspected = inspected;
		this.#messages = messages;
	}

	async resumeOf(attempt: StoredAttempt) {
		const { store, version } = this.#inspected;
		const { id, evidence } = lastOf(attempt);
		if (typeof evidence === 'undefined') return;
		return await readResume(store.resumeOf(id), { version: await version() });
	}

	async hasEnded(attempt: StoredAttempt) {
		return await this.#ended.get(attempt);
	}
}

/** Whether a stored score ends the Attempt at one of the earlier `messages`. */
async function hasBlocked(attempt: StoredAttempt, messages: readonly Message[]) {
	const blocked = await Promise.all(
		messages.map(async ({ scores }, index) => {
			const entry = attempt[index];
			return typeof entry === 'undefined' ? false : await hasStoredBlock(scores, entry);
		}),
	);
	return blocked.includes(true);
}

/** Whether a stored score of a blocking Grader ends the conversation at this reply. */
async function hasStoredBlock({ checks, judges }: ScorePlan, entry: StoredEntry) {
	const scores = await Promise.all([
		...checks.map(async check => {
			const stored = await check.read(entry, text => text);
			return stored?.score;
		}),
		...judges.map(async judge => {
			const stored = await judge.read(entry, text => text);
			return typeof stored === 'undefined' ? stored : tally(stored.verdicts);
		}),
	]);
	return isBlocked(scores.filter(score => typeof score !== 'undefined'));
}

/** The IDs of the sessions to keep by the key of each chain in use. */
export type KeptSessions = ReadonlyMap<string, ReadonlySet<string>>;

export type SessionScope = 'unused' | 'superseded';

/** What `asc clean` keeps of the cache. */
export async function keptSessions(inspected: Inspected, scope: SessionScope) {
	const { digests, conversations, stored } = inspected;
	const kept = new Map<string, ReadonlySet<string>>();
	await Promise.all(
		conversations.map(async planned => {
			const keyed = keyMessages(inspected, planned);
			const chains = await Promise.all(keyed.map(async ({ key }) => await stored.get(key)));
			// A Session whose earlier message no longer counts belongs to no Attempt.
			const used =
				scope === 'unused'
					? chains.flatMap(({ sessions }) => sessions)
					: reusableAttempts(chains, digests).flat();
			const ids = new Set(used.map(({ id }) => id));
			for (const { key } of keyed) kept.set(key, ids);
		}),
	);
	return kept satisfies KeptSessions;
}
