import { expect, test } from 'vitest';

import { selectAttempts, type AttemptFacts } from './select.ts';

const LENGTH = 2;
const RESUME = 'resume';
const NOTHING = { current: [], resumable: [], stranded: [], unscored: [] };

test('an Attempt counts when it finished this conversation', async () => {
	expect.assertions(3);

	const complete = attempt({ length: 2 });
	const blocked = attempt({ isRecorded: true, hasEnded: true });
	// No Grader runs on the replies after a block.
	const unscored = attempt({ length: 2, unscored: 1, isRecorded: true, hasEnded: true });
	for (const own of [complete, blocked, unscored]) {
		// oxlint-disable-next-line no-await-in-loop -- each one is a case of its own
		const selection = await selectAttempts([own], LENGTH, FACTS);
		expect(selection).toStrictEqual({ ...NOTHING, current: [{ attempt: own }] });
	}
});

test('another machine ignores what did not finish this conversation', async () => {
	expect.assertions(1);

	// An edit of a later message rules out a Blocked Attempt like the ones that went on.
	const blocked = attempt({ hasEnded: true });
	const open = attempt({});
	const loosened = attempt({ isRecorded: true });
	const unscored = attempt({ length: 2, unscored: 1 });
	const complete = attempt({ length: 2 });
	const attempts = [blocked, open, loosened, unscored, complete];
	await expect(selectAttempts(attempts, LENGTH, FACTS)).resolves.toStrictEqual({
		current: [{ attempt: complete }],
		resumable: [],
		stranded: [blocked, open, loosened],
		unscored: [unscored],
	});
});

test('the machine that began an Attempt gets what continues it', async () => {
	expect.assertions(1);

	const blocked = attempt({ hasEnded: true, resume: RESUME });
	const open = attempt({ resume: RESUME });
	// The Attempts that passed the old Grader would otherwise come first.
	const loosened = attempt({ isRecorded: true, resume: RESUME });
	const attempts = [blocked, open, loosened];
	await expect(selectAttempts(attempts, LENGTH, FACTS)).resolves.toStrictEqual({
		...NOTHING,
		current: [{ attempt: loosened, resume: RESUME }],
		resumable: [
			{ attempt: blocked, resume: RESUME },
			{ attempt: open, resume: RESUME },
		],
	});
});

interface Known {
	readonly length?: 1 | 2;
	/** The index of the first reply without a score. */
	readonly unscored?: number;
	readonly isRecorded?: boolean;
	readonly hasEnded?: boolean;
	readonly resume?: string;
}

type KnownAttempt = readonly [Known] | readonly [Known, Known];
function attempt(known: Known): KnownAttempt {
	return known.length === 2 ? [known, known] : [known];
}

const FACTS: AttemptFacts<KnownAttempt, string> = {
	firstUnscored: ([{ unscored }]) => unscored,
	recorded(attempt) {
		const [{ isRecorded = false }] = attempt;
		if (isRecorded) return attempt;
	},
	resumeOf: async ([{ resume }]) => await Promise.resolve(resume),
	hasEnded: async ([{ hasEnded = false }]) => await Promise.resolve(hasEnded),
};
