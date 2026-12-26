import { describe, expect, test } from 'vitest';

import { isOpen, linkAttempts, selectAttempts, stateOf, type AttemptFacts } from './attempts.ts';

describe(linkAttempts, () => {
	test('a first Session gives one Attempt however often it was continued', () => {
		expect.assertions(1);

		const attempts = linkAttempts([
			[session('a1'), session('a2'), session('a3')],
			[session('b1', 'a1'), session('b2', 'a2'), session('b3', 'a2')],
			[session('c3', 'b3')],
		]);

		expect(idsOf(attempts)).toStrictEqual([['a1', 'b1'], ['a2', 'b3', 'c3'], ['a3']]);
	});

	test('the earliest of two equal continuations counts', () => {
		expect.assertions(1);

		const attempts = linkAttempts([
			[session('a1')],
			[session('b1', 'a1'), session('b2', 'a1')],
		]);

		expect(idsOf(attempts)).toStrictEqual([['a1', 'b1']]);
	});

	test('a Session whose earlier message no longer counts belongs to no Attempt', () => {
		expect.assertions(1);

		const attempts = linkAttempts([[session('a2')], [session('b1', 'a1')]]);
		expect(idsOf(attempts)).toStrictEqual([['a2']]);
	});
});

describe(selectAttempts, () => {
	test('one Attempt that this machine cannot continue sets aside every other one', async () => {
		expect.assertions(2);

		// Only the blocked Attempts would remain. Their share would then be too high.
		const attempts = [
			attempt('a', { hasEnded: true }),
			attempt('b'),
			attempt('c', { hasEnded: true }),
		];
		await expect(selectAttempts(attempts, 2, facts())).resolves.toStrictEqual({
			kept: [],
			lacks: 'stranded',
		});
		await expect(
			selectAttempts(attempts, 2, facts({ canResume: true })),
		).resolves.toStrictEqual({ kept: attempts });
	});

	test('a finished Attempt without a needed score sets aside the blocked ones too', async () => {
		expect.assertions(1);

		const attempts = [
			attempt('a', { hasEnded: true }),
			attempt('b', { length: 2, canScore: false }),
		];
		await expect(selectAttempts(attempts, 2, facts())).resolves.toStrictEqual({
			kept: [],
			lacks: 'unscored',
		});
	});

	test('a single message leaves out only the Attempts without a score', async () => {
		expect.assertions(1);

		const scored = attempt('a');
		const attempts = [scored, attempt('b', { canScore: false })];
		await expect(selectAttempts(attempts, 1, facts())).resolves.toStrictEqual({
			kept: [scored],
			lacks: 'unscored',
		});
	});

	test('an Attempt that a crash ended early leaves the others alone', async () => {
		expect.assertions(1);

		// A later Wave reads the errored Attempt of its own Invocation again.
		const attempts = [attempt('a', { length: 2 }), attempt('b', { hasEnded: true })];
		await expect(selectAttempts(attempts, 2, facts())).resolves.toStrictEqual({
			kept: attempts,
		});
	});

	test('an Attempt that can go on needs no Votes', async () => {
		expect.assertions(1);

		const state = stateOf(attempt('a'), 2, {
			...facts({ canResume: true }),
			async hasEnded() {
				throw await Promise.resolve(new Error('It cast Votes.'));
			},
		});
		await expect(state).resolves.toBe('usable');
	});
});

test.for([
	{ length: 1, hasEnded: false, open: true },
	// A blocked reply never gets the next message.
	{ length: 1, hasEnded: true, open: false },
	{ length: 2, hasEnded: false, open: false },
])('an Attempt with $length of 2 messages that ended: $hasEnded', async ({ open, ...own }) => {
	expect.assertions(1);
	await expect(isOpen(attempt('a', own), 2, facts())).resolves.toBe(open);
});

interface Facts {
	readonly length?: number;
	readonly canScore?: boolean;
	readonly hasEnded?: boolean;
}

type KnownAttempt = ReturnType<typeof attempt>;
function attempt(id: string, { length = 1, canScore = true, hasEnded = false }: Facts = {}) {
	const session = { id, canScore, hasEnded };
	return length === 1 ? ([session] as const) : ([session, session] as const);
}

// oxlint-disable-next-line slopstopper/prefer-class-over-factory -- a fixture of a plain contract
function facts({ canResume = false } = {}): AttemptFacts<KnownAttempt> {
	return {
		canScore: ([{ canScore }]) => canScore,
		canResume: async () => await Promise.resolve(canResume),
		hasEnded: async ([{ hasEnded }]) => await Promise.resolve(hasEnded),
	};
}

function session(id: string, continues?: string) {
	return { id, session: typeof continues === 'undefined' ? {} : { continues } };
}

function idsOf(attempts: Iterable<readonly { readonly id: string }[]>) {
	return Array.from(attempts, sessions => sessions.map(({ id }) => id));
}
