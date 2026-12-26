import { runTrial, type Draw, type Random, type Scenario } from './index.ts';

const CASES = 12;
const LOSS = 0.1;

/**
 * One tenth of the Plugin conversations go wrong at the first message. Every later message then
 * fails. When each Attempt sends every message itself, its Runs are independent. The first scenario
 * of a Canary at the margin already covers that.
 */
export const CONVERSATIONS = [
	{
		name: 'One shared first reply (12 Canaries at the margin, all Runs of a Condition continue it)',
		sample(random) {
			const lost = Array.from({ length: CASES }, () => random() < LOSS);
			return {
				full: runTrial({
					role: 'canary',
					cases: CASES,
					draw: (index, condition) => ({
						status: 'completed',
						score: condition === 'plugin' && lost[index] === true ? 0 : 1,
					}),
				}),
			};
		},
	},
	{
		name: 'Blocked Runs (no Target effect, 40% of the first replies block)',
		falseVerdict: 'IMPROVED',
		sample: random => ({
			full: runTrial({
				role: 'target',
				cases: CASES,
				draw: () => replyAfter(random, 0.6),
			}),
		}),
	},
	{
		name: 'Blocked Runs (Plugin raises the first reply from 0.40 to 0.95)',
		sample: random => ({
			full: runTrial({
				role: 'target',
				cases: CASES,
				draw: (_, condition) => replyAfter(random, condition === 'plugin' ? 0.95 : 0.4),
			}),
		}),
	},
] satisfies readonly Scenario[];

/** A failed first reply blocks the Run. */
function replyAfter(random: Random, first: number): Draw {
	return random() >= first
		? { status: 'blocked', score: 0 }
		: { status: 'completed', score: random() < 0.9 ? 1 : 0 };
}
