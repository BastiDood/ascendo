import { describe, expect, test } from 'vitest';

import { messageFacts, type BlockedFacts, type ReplyFacts } from './facts.ts';

const GONE = 'probe:file:shared/old.md';
const STATE = { [GONE]: 'before the deletion' };

describe('a deleted file that `triggers` covers', () => {
	test('counts from the state of a stored Session', () => {
		expect.assertions(1);
		const stored: ReplyFacts = {
			id: 'a',
			startedAt: '2026-01-01',
			completed: true,
			state: STATE,
			observed: {},
			scores: new Set<string>(),
			local: true,
			session: {},
		};
		expect(reachedWith([stored], [])).toStrictEqual(new Set([GONE]));
	});

	test('counts from the state of a Blocked Attempt', () => {
		expect.assertions(1);
		const missed = { session: 'a', state: STATE, scores: [] };
		expect(reachedWith([], [missed])).toStrictEqual(new Set([GONE]));
	});
});

function reachedWith(sessions: readonly ReplyFacts[], blocked: readonly BlockedFacts[]) {
	const files = [{ plugin: 'probe', pattern: 'shared/**' }];
	const { chain } = messageFacts(
		{ path: [0], declared: { dependencies: new Set<string>(), files } },
		{ scores: [], blocking: [] },
		{ chain: { sessions, reached: new Set<string>(), broken: [] }, blocked },
		new Map<string, string>(),
	);
	return chain.reached;
}
