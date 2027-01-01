import { formatRate, formatScore } from '@ascendo/format';
import {
	creditOf,
	conditionLabel,
	dependencyLabel,
	lastMessage,
	prerequisiteText,
	voteErrorText,
	type FinishedRun,
	type Reuse,
	type RunRecord,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { DecisionBadge } from '@ascendo/ui/grader.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { Cell, scoreFill, UnavailableMark } from '@ascendo/ui/score.tsx';
import { badge, TONE_INFO } from '@ascendo/ui/tone.ts';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import {
	PILL_BUTTON,
	OUTCOME_BLOCKED_ICON,
	OUTCOME_BLOCKED_TEXT,
	OUTCOME_INTERRUPTED_TEXT,
	OUTCOME_INTERRUPTED_ICON,
	OUTCOME_ERRORED_TEXT,
	OUTCOME_ERRORED_ICON,
} from '#render/page/ui/marks.ts';

import { attemptLabel } from './runs.ts';

export const outcome = tv({
	slots: { cell: '', icon: '' },
	variants: {
		status: {
			interrupted: {
				cell: 'bg-[repeating-linear-gradient(45deg,var(--color-caution)_0_2px,transparent_2px_4px)]',
				icon: cn(OUTCOME_INTERRUPTED_ICON, OUTCOME_INTERRUPTED_TEXT),
			},
			errored: {
				cell: 'bg-muted ring-2 ring-score-fail ring-inset',
				icon: cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT),
			},
			blocked: {
				cell: 'bg-score-fail bg-linear-to-r from-background to-background bg-size-[60%_25%] bg-center bg-no-repeat',
				icon: cn(OUTCOME_BLOCKED_ICON, OUTCOME_BLOCKED_TEXT),
			},
		},
	},
})();

export function AttemptBadges({ attempts, tone }: { attempts: readonly number[]; tone: string }) {
	return (
		<span class="flex gap-1 tabular-nums *:shrink-0">
			<For each={attempts}>
				{attempt => (
					<Badge class={tone} title={`Attempt #${attempt}`}>
						#{attempt}
					</Badge>
				)}
			</For>
		</span>
	);
}

/** One attempt as a cell in the color of its score. */
export function RunCell({ run }: { run: RunRecord }) {
	const title = cellTitle(run);
	let label: string;
	if (run.status === 'completed') {
		if (!run.graders.some(grade => creditOf(grade) === null)) {
			const fill =
				typeof run.scoreUpper === 'undefined' ? scoreFill(run.score) : 'bg-caution';
			return <Cell fill={fill} title={title} />;
		}
		label = `${title} Some Grader Evidence is Unavailable.`;
	} else {
		const status = outcomeStatus(run);
		if (status !== 'unavailable') return <Cell fill={outcome.cell({ status })} title={title} />;

		label = title;
	}

	return (
		<span class="inline-flex" title={label}>
			<UnavailableMark />
			<span class="sr-only">{label}</span>
		</span>
	);
}

const cachedIcon = tv({
	base: 'text-muted-foreground',
	variants: {
		kind: { session: 'icon-[lucide--database]', grade: 'icon-[lucide--clipboard-check]' },
	},
});

/** What an earlier invocation already did of an attempt. */
export function CachedIcon({ kind, reused }: { kind: 'session' | 'grade'; reused: boolean }) {
	return (
		<Show when={reused}>
			<Icon
				class={cachedIcon({ kind })}
				label={`This invocation took the ${kind} from the store of an earlier invocation.`}
			/>
		</Show>
	);
}

/** Another harness version made a part of the attempt. */
const STALE_ICON = 'icon-[lucide--history]';

const STALE_LABEL = 'Version Mismatch';
export function StaleIcon({
	run: {
		stale,
		versions: { run, judge },
	},
}: {
	run: FinishedRun;
}) {
	if (!stale) return null;

	const label = [STALE_LABEL, `Sessions: ${run.join(', ')}.`];
	if (judge.length > 0) label.push(`Votes: ${judge.join(', ')}.`);
	return <Icon class={cn(STALE_ICON, 'text-caution')} label={label.join(' ')} />;
}

interface ReuseIconProps {
	readonly target?: string;
	readonly condition: RunRecord['condition'];
	/** Absent when a stop cut the condition off before its lookup. */
	readonly reuse: Reuse | undefined;
}

/** The label says why the condition reused its stored sessions or ran them again. */
export function ReuseIcon({ condition, reuse, target }: ReuseIconProps) {
	return (
		<Show when={reuse} keyed>
			{reuse => {
				const label = reuseText(condition, reuse);
				const badge = <ReuseBadge reused={reuse.type === 'reused'} label={label} />;

				return (
					<Show when={target} keyed fallback={badge}>
						{target => (
							<Popover id={target} label={label} class={PILL_BUTTON} trigger={badge}>
								<p class="max-w-sm wrap-anywhere">{label}</p>
							</Popover>
						)}
					</Show>
				);
			}}
		</Show>
	);
}

function reuseText(condition: RunRecord['condition'], reuse: Reuse) {
	const label = conditionLabel(condition);
	const ran = `${label} ran new sessions.`;

	switch (reuse.type) {
		case 'reused':
			return `${label} reused stored sessions. The inputs and dependencies for this case are unchanged.`;
		case 'new':
			return `${ran} Ascendo found no stored session matching the inputs for one of the messages.`;
		case 'forced':
			return `${ran} You requested a refresh.`;
		case 'errored':
			return `${ran} For one message, every matching session ended with an error.`;
		case 'changed':
			return `${ran} The following dependencies changed since the closest matching session: ${reuse.dependencies.map(id => `\`${dependencyLabel(id)}\``).join(', ')}.`;
		case 'unreadable':
			return `${ran} Ascendo could not open the stored sessions.`;
		case 'unscored':
			return `${ran} A new or updated grader needs evidence that is missing from this machine.`;
		case 'stranded':
			return `${ran} Ascendo could not resume an incomplete attempt. The attempt may have started on another machine or account. The harness version may have changed or cleanup may have removed the resume data.`;
	}
}

/** Whether a Condition reused its Sessions or ran them again. */
export function ReuseBadge({ reused, label }: { reused: boolean; label: string }) {
	const { tone, icon } = reuseStyle({ reused });
	return (
		<Badge class={tone()}>
			<Icon class={icon()} label={label} />
		</Badge>
	);
}

const RERUN = badge({
	class: 'border-current/40 bg-current/10 text-violet-700 dark:bg-current/15 dark:text-violet-300',
});

const reuseStyle = tv({
	slots: { tone: '', icon: '' },
	variants: {
		reused: {
			true: { tone: TONE_INFO, icon: 'icon-[lucide--recycle]' },
			false: { tone: RERUN, icon: 'icon-[lucide--refresh-cw]' },
		},
	},
});

/** The outcome of an attempt: its score, or an icon when it has none. */
export function Outcome({ run }: { run: RunRecord }) {
	if (run.status === 'completed') {
		return typeof run.scoreUpper === 'undefined' ? (
			<span class={run.score === 1 ? 'text-gain' : 'text-loss'}>{formatRate(run.score)}</span>
		) : (
			<span class="text-caution">{formatScore(run.score, run.scoreUpper)}</span>
		);
	}

	const status = outcomeStatus(run);
	if (status === 'unavailable') return <DecisionBadge decision="unavailable" />;

	let label: string;
	if (run.status === 'errored') {
		const { session } = lastMessage(run);
		label = ['The session ended with an error.', ...session.errors].join(' ');
	} else {
		label = cellTitle(run);
	}
	return <Icon class={outcome.icon({ status })} label={label} />;
}

function cellTitle(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			if (run.reason !== 'prerequisite') {
				return run.reason === 'vote-error'
					? voteErrorText(run.voteError)
					: `${attemptLabel(run)} was interrupted by a stop request or a run error.`;
			}

			return `${attemptLabel(run)} has no score ${prerequisiteText(run.prerequisite)}.`;
		case 'errored':
			return `${attemptLabel(run)} ended with an error.`;
		case 'blocked': {
			const { case: owner } = lastMessage(run);
			return `A grader for \`${owner}\` blocked ${attemptLabel(run)}.`;
		}
		case 'completed':
			return typeof run.scoreUpper === 'undefined'
				? `${attemptLabel(run)} scored ${formatRate(run.score)}.`
				: `${attemptLabel(run)} scored between ${formatRate(run.score)} and ${formatRate(run.scoreUpper)}.`;
	}
}

function outcomeStatus(run: Exclude<RunRecord, { status: 'completed' }>) {
	if (run.status !== 'interrupted') return run.status;
	if (run.reason === 'prerequisite') return 'unavailable';
	return run.reason === 'vote-error' ? 'errored' : 'interrupted';
}
