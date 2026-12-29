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
	'bg-[repeating-linear-gradient(45deg,var(--color-muted-foreground)_0_2px,transparent_2px_4px)]';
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
			return `${label} reused stored sessions. Every skill, command, agent, and handler that a session of this case ever used is the same.`;
		case 'new':
			return `${ran} The store had none for the current inputs of a message.`;
		case 'forced':
			return `${ran} A refresh replaced the stored ones.`;
		case 'errored':
			return `${ran} Every stored one of a message ended with an error.`;
		case 'changed':
			return `${ran} These parts changed since the closest stored session: ${reuse.dependencies.map(id => dependencyLabel(id)).join(', ')}.`;
		case 'unreadable':
			return `${ran} The stored ones are unreadable.`;
		case 'unscored':
			return `${ran} A grader is new or changed. This machine has no evidence of the stored sessions to score.`;
		case 'stranded':
			return `${ran} The stored ones still need a message. This machine cannot continue them. Another machine or account ran them, the harness version changed, or a cleanup deleted what they need.`;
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
						label={['The session errored.', ...session.errors].join(' ')}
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
				<span class={run.passed ? 'text-gain' : 'text-loss'}>{formatRate(run.score)}</span>
			);
	}
}

function cellTitle(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return typeof run.voteError === 'undefined'
				? `A stop or an errored Run cut ${attemptLabel(run)} off.`
				: voteErrorText(run.voteError);
		case 'errored':
			return `${attemptLabel(run)} errored.`;
		case 'blocked': {
			const { case: owner } = lastMessage(run);
			return `A Grader of \`${owner}\` blocked ${attemptLabel(run)}.`;
		}
		case 'completed':
			return `${attemptLabel(run)} scored ${formatRate(run.score)}.`;
	}
}
