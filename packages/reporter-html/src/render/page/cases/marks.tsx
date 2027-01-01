import { formatRate } from '@ascendo/format';
import {
	conditionLabel,
	dependencyLabel,
	lastMessage,
	unavailableChecks,
	voteErrorText,
	type FinishedRun,
	type Reuse,
	type RunRecord,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { Cell, scoreFill, UnavailableMark } from '@ascendo/ui/score.tsx';
import { badge, TONE_INFO } from '@ascendo/ui/tone.ts';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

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

/** The fills of an attempt without a score. */
export const CELL_INTERRUPTED =
	'bg-[repeating-linear-gradient(45deg,var(--color-caution)_0_2px,transparent_2px_4px)]';
export const CELL_ERRORED = 'bg-muted ring-2 ring-score-fail ring-inset';
/** A bar crosses the color of a failed Run. A blocked Run of a Target counts as 0. */
export const CELL_BLOCKED =
	'bg-score-fail bg-linear-to-r from-background to-background bg-size-[60%_25%] bg-center bg-no-repeat';

/** One attempt as a cell in the color of its score. */
export function RunCell({ run }: { run: RunRecord }) {
	const { length: unavailable } = unavailableChecks(run);
	if (run.status !== 'completed' || unavailable === 0) {
		return <Cell fill={cellFill(run)} title={cellTitle(run)} />;
	}

	const label = `${cellTitle(run)} Check Evidence Unavailable.`;
	return (
		<span class="inline-flex" title={label}>
			<UnavailableMark />
			<span class="sr-only">{label}</span>
		</span>
	);
}

function cellFill(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return CELL_INTERRUPTED;
		case 'errored':
			return CELL_ERRORED;
		case 'blocked':
			return CELL_BLOCKED;
		case 'completed':
			return scoreFill(run.score);
	}
}

/** What an earlier invocation already did of an attempt. */
export function CachedIcon({ kind, reused }: { kind: 'session' | 'grade'; reused: boolean }) {
	return (
		<Show when={reused}>
			<Icon
				class={cn(
					'text-muted-foreground',
					kind === 'session'
						? 'icon-[lucide--database]'
						: 'icon-[lucide--clipboard-check]',
				)}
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
	return (
		<span class="flex text-caution">
			<Icon class={STALE_ICON} label={label.join(' ')} />
		</span>
	);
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
							<Popover
								id={target}
								label={label}
								class={cn(PILL_BUTTON, 'gap-2 @max-case-table:min-h-8.5')}
								trigger={
									<>
										{badge}
										<span class="bg-transparent! text-muted-foreground @max-xs:hidden @case-table:hidden">
											Cache
										</span>
									</>
								}
							>
								<p class="max-w-sm wrap-anywhere">{label}</p>
							</Popover>
						)}
					</Show>
				);
			}}
		</Show>
	);
}

const RERUN = badge({
	class: 'border-current/40 bg-current/10 text-violet-700 dark:bg-current/15 dark:text-violet-300',
});

/** Whether a condition of a case reused its stored attempts or ran them again. */
export function ReuseBadge({ reused, label }: { reused: boolean; label: string }) {
	let tone: string;
	let icon: string;
	if (reused) {
		tone = TONE_INFO;
		icon = 'icon-[lucide--recycle]';
	} else {
		tone = RERUN;
		icon = 'icon-[lucide--refresh-cw]';
	}

	return (
		<Badge class={tone}>
			<Icon class={icon} label={label} />
		</Badge>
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

/** The outcome of an attempt: its score, or an icon when it has none. */
export function Outcome({ run }: { run: RunRecord }) {
	switch (run.status) {
		case 'interrupted':
			return (
				<span class={cn('inline-flex items-center align-middle', OUTCOME_INTERRUPTED_TEXT)}>
					<Icon class={OUTCOME_INTERRUPTED_ICON} label={cellTitle(run)} />
				</span>
			);
		case 'errored': {
			const { session } = lastMessage(run);
			return (
				<span class={cn('inline-flex items-center align-middle', OUTCOME_ERRORED_TEXT)}>
					<Icon
						class={OUTCOME_ERRORED_ICON}
						label={['The session ended with an error.', ...session.errors].join(' ')}
					/>
				</span>
			);
		}
		case 'blocked':
			return (
				<span class={cn('inline-flex items-center align-middle', OUTCOME_BLOCKED_TEXT)}>
					<Icon class={OUTCOME_BLOCKED_ICON} label={cellTitle(run)} />
				</span>
			);
		case 'completed':
			return (
				<span class={run.score === 1 ? 'text-gain' : 'text-loss'}>
					{formatRate(run.score)}
				</span>
			);
	}
}

function cellTitle(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return typeof run.voteError === 'undefined'
				? `${attemptLabel(run)} was interrupted by a stop request or a run error.`
				: voteErrorText(run.voteError);
		case 'errored':
			return `${attemptLabel(run)} ended with an error.`;
		case 'blocked': {
			const { case: owner } = lastMessage(run);
			return `A grader for \`${owner}\` blocked ${attemptLabel(run)}.`;
		}
		case 'completed':
			return `${attemptLabel(run)} scored ${formatRate(run.score)}.`;
	}
}
