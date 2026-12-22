import type { Cleanup } from '@ascendo/runner/clean/inlined';

interface Consequence {
	readonly what: string;
	/** What the user cannot do afterwards or has to pay for. */
	readonly loss: string;
}

export const CONSEQUENCES = {
	logs: {
		what: 'raw logs, reports, and their HTML pages',
		loss: 'Safe. No run is lost. You can no longer pin an old report.',
	},
	unused: {
		what: 'runs that your current suite cannot use',
		loss: 'Usually safe. Another branch can still need them and would pay for them again.',
	},
	superseded: {
		what: 'every run that the next `asc run` would not reuse',
		loss: 'Safe if you keep your last edits. If you revert one, its runs cost money again.',
	},
	transcripts: {
		what: 'everything that agents, tools, and graders wrote',
		loss: 'All scores stay. You cannot read why a run failed. Editing a grader reruns the agent.',
	},
} as const satisfies Record<Cleanup, Consequence>;
