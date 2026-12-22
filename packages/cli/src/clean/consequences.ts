import type { Cleanup } from '@ascendo/runner/clean/inlined';

/** How a loss can cost the user money. */
export type Risk = 'none' | 'other-branches' | 'reverts' | 'grader-edits';

interface Consequence {
	readonly title: string;
	readonly risk: Risk;
	/** What the user cannot do afterwards or has to pay for. */
	readonly loss: string;
}

export const CONSEQUENCES = {
	logs: {
		title: 'Raw Logs, Reports, and HTML Pages',
		risk: 'none',
		loss: 'No run is lost. You can no longer pin an old report.',
	},
	unused: {
		title: 'Runs Outside the Current Suite',
		risk: 'other-branches',
		loss: 'Another branch can still need them. It would then pay for them again.',
	},
	superseded: {
		title: 'Runs That the Next Evaluation Would Not Reuse',
		risk: 'reverts',
		loss: 'If you revert your last edits, these runs cost money again.',
	},
	transcripts: {
		title: 'Everything That Agents, Tools, and Graders Wrote',
		risk: 'grader-edits',
		loss: 'All scores stay. You cannot read why a run failed. Editing a grader runs the agent again.',
	},
} as const satisfies Record<Cleanup, Consequence>;
