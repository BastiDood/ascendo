import type { Condition, Role } from '@ascendo/reporter';

import { DEFAULT_LABEL, runTrial, type Random, type Scenario } from './trial.ts';

const ROOTS = 20;
/** The messages after each Root Case. */
const FOLLOWERS = 2;

interface Follower {
	readonly root: string;
	readonly position: number;
}

const CASES = Array.from({ length: ROOTS * (1 + FOLLOWERS) }, (_, index): Follower => {
	const position = index % (1 + FOLLOWERS);
	return { root: String((index - position) / (1 + FOLLOWERS)), position };
});

/** The Cases of the only Conversation with several Cases. */
const LONG = 6;
const LONG_ROOT = 'long';

/** One Conversation is much longer than any other. */
const UNEVEN = [
	...Array.from({ length: 40 }, (_, index) => String(index)),
	...Array.from({ length: LONG }, () => LONG_ROOT),
];

/** The Cases of one Attempt share the first reply. A bad one then fails all of them at once. */
export const CONVERSATIONS = [
	{
		name: 'Shared replies (Canaries at the margin, a bad first reply fails 3 Cases at once)',
		falseVerdict: 'SUSTAINED',
		async sample(random) {
			const failed = sharedDraw((condition: Condition) =>
				condition === 'plugin' ? random() < 0.1 : false,
			);
			return {
				[DEFAULT_LABEL]: await runTrial({
					role: 'canary',
					cases: CASES,
					rootOf,
					draw: ({ root }, condition, attempt) => ({
						score: failed(root, condition, attempt) ? 0 : 1,
					}),
				}),
			};
		},
	},
	{
		name: 'Shared replies (no Target effect, half of the first replies fail 3 Cases at once)',
		falseVerdict: 'IMPROVED',
		async sample(random) {
			const failed = sharedDraw(() => random() < 0.5);
			return {
				[DEFAULT_LABEL]: await runTrial({
					role: 'target',
					cases: CASES,
					rootOf,
					draw: ({ root }, condition, attempt) => ({
						score: failed(root, condition, attempt) ? 0 : 1,
					}),
				}),
			};
		},
	},
	{
		name: 'Uneven Conversations (Canaries at the margin, only the 6 Cases of one Conversation fail)',
		falseVerdict: 'SUSTAINED',
		sample: async random => ({
			[DEFAULT_LABEL]: await unevenTrial('canary', random, (root, condition) =>
				// The mean loss over all Cases is 0.1.
				root === LONG_ROOT && condition === 'plugin' ? 1 - (UNEVEN.length * 0.1) / LONG : 1,
			),
		}),
	},
	{
		name: 'Uneven Conversations (no Target effect, 6 Cases of one Conversation fail at once)',
		falseVerdict: 'IMPROVED',
		sample: async random => ({
			[DEFAULT_LABEL]: await unevenTrial('target', random, () => 0.5),
		}),
	},
	{
		name: 'Uneven Conversations (40 single Canaries and one Conversation of 6 at 0.99)',
		sample: async random => ({
			[DEFAULT_LABEL]: await unevenTrial('canary', random, () => 0.99),
		}),
	},
	{
		name: 'Blocked Runs (no Target effect, 40% of the first replies block)',
		falseVerdict: 'IMPROVED',
		sample: async random => ({ [DEFAULT_LABEL]: await blockingTrial(random, () => 0.6) }),
	},
	{
		name: 'Blocked Runs (Plugin raises the first reply from 0.40 to 0.95)',
		sample: async random => ({
			[DEFAULT_LABEL]: await blockingTrial(random, condition =>
				condition === 'plugin' ? 0.95 : 0.4,
			),
		}),
	},
] satisfies readonly Scenario[];

/** All Cases of a Conversation pass or fail together. */
async function unevenTrial(
	role: Role,
	random: Random,
	passRate: (root: string, condition: Condition) => number,
) {
	const drawn = sharedDraw(random);
	return await runTrial({
		role,
		cases: UNEVEN,
		rootOf: root => root,
		draw: (root, condition, attempt) => ({
			score: drawn(root, condition, attempt) < passRate(root, condition) ? 1 : 0,
		}),
	});
}

/** A failed first reply blocks every later Case of the Attempt. */
async function blockingTrial(random: Random, passRate: (condition: Condition) => number) {
	const failed = sharedDraw(condition => random() >= passRate(condition));
	return await runTrial({
		role: 'target',
		cases: CASES,
		rootOf,
		draw({ root, position }, condition, attempt) {
			const hasFailed = failed(root, condition, attempt);

			// The first Case scores the reply itself. The others never got their messages.
			return hasFailed
				? { score: position === 0 ? 0 : null }
				: { score: position === 0 ? 1 : Number(random() < 0.9) };
		},
	});
}

function rootOf({ root }: Pick<Follower, 'root'>) {
	return root;
}

/** Draws once for each Root Case, Condition, and Attempt. */
function sharedDraw<Drawn>(sample: (condition: Condition) => Drawn) {
	const known = new Map<string, Drawn>();
	return (root: string, condition: Condition, attempt: number) =>
		known.getOrInsertComputed([root, condition, attempt].join(':'), () => sample(condition));
}
