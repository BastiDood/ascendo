import type { Flag, FinishedRun, RunRecord } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { formatRate, scoreFill, TONE } from '#html/client/ui/format.ts';
import { Icon } from '#html/client/ui/icon.tsx';
import { OUTCOME } from '#html/client/ui/marks.ts';

import { attemptLabel } from './runs.ts';

/** How a trigger fared, as its badge shows it. */
const TRIGGER = {
	fired: { tone: TONE.positive, icon: 'icon-[lucide--zap]' },
	partial: { tone: TONE.caution, icon: 'icon-[lucide--zap]' },
	silent: { tone: TONE.caution, icon: 'icon-[lucide--zap-off]' },
	unexpected: { tone: TONE.negative, icon: 'icon-[lucide--triangle-alert]' },
};

interface TriggerBadgeProps {
	readonly state: keyof typeof TRIGGER;
	/** A sentence that explains the badge on hover. */
	readonly title?: string;
	readonly children?: JSX.Element;
}

/** A trigger in the tone and with the icon of how it fared. */
export function TriggerBadge({ state, title, children }: TriggerBadgeProps) {
	const { tone, icon } = TRIGGER[state];
	return (
		<span class={`${tone} font-mono`} title={title}>
			<span class={icon} />
			{children}
		</span>
	);
}

/** The flags that mark a case with an icon; the badge of a missed trigger already shows it. */
export const FLAG = {
	SATURATED: {
		icon: 'icon-[lucide--gauge]',
		label: 'The baseline already scores at least 90%. The plugin has little room to gain.',
	},
	MISSED: null,
} satisfies Record<Flag, { icon: string; label: string } | null>;

export function FlagIcon({ flag }: { flag: Flag }) {
	const mark = FLAG[flag];
	return mark === null ? null : (
		<span class="text-caution">
			<Icon class={mark.icon} label={mark.label} />
		</span>
	);
}

/** The fills of an attempt without a score. */
export const CELL = {
	interrupted:
		'bg-[repeating-linear-gradient(45deg,var(--color-muted-foreground)_0_2px,transparent_2px_4px)]',
	errored: 'bg-muted ring-2 ring-score-fail ring-inset',
};

/** One attempt as a cell in the color of its score. */
export function RunCell({ run }: { run: RunRecord }) {
	return <Cell fill={cellFill(run)} title={cellTitle(run)} />;
}

export function Cell({ fill, title }: { fill: string; title?: string }) {
	return <span class={`block size-3 rounded-xs ${fill}`} title={title} />;
}

/** What an earlier invocation already did of an attempt. */
export const CACHED = {
	session: {
		icon: 'icon-[lucide--database]',
		label: 'This invocation took the session from the store of an earlier invocation.',
	},
	grades: {
		icon: 'icon-[lucide--clipboard-check]',
		label: 'This invocation took the grades from the store of an earlier invocation.',
	},
};

/** A cached session, then cached grades, which come only with a cached session. */
export function CachedIcons({ run: { reused } }: { run: FinishedRun }) {
	switch (reused) {
		case 'none':
			return null;
		case 'session':
			return (
				<span class="flex gap-1.5 text-muted-foreground">
					<Icon class={CACHED.session.icon} label={CACHED.session.label} />
				</span>
			);
		case 'grade':
			return (
				<span class="flex gap-1.5 text-muted-foreground">
					<Icon class={CACHED.session.icon} label={CACHED.session.label} />
					<Icon class={CACHED.grades.icon} label={CACHED.grades.label} />
				</span>
			);
	}
}

/** Another harness version made a part of the attempt. */
export const STALE = {
	icon: 'icon-[lucide--history]',
	label: 'Another harness version made this run.',
};

export function StaleIcon({ run: { stale, versions } }: { run: FinishedRun }) {
	if (!stale) return null;

	const { run, judge } = versions;
	const label = [STALE.label, `Sessions: ${run.join(', ')}.`];
	if (judge.length > 0) label.push(`Votes: ${judge.join(', ')}.`);
	return (
		<span class="flex text-caution">
			<Icon class={STALE.icon} label={label.join(' ')} />
		</span>
	);
}

/** The outcome of an attempt: its score, or an icon when it has none. */
export function Outcome({ run }: { run: RunRecord }) {
	switch (run.status) {
		case 'interrupted':
			return (
				<span class={`inline-flex ${OUTCOME.interrupted.text}`}>
					<Icon class={OUTCOME.interrupted.icon} label="A stop cut this attempt off." />
				</span>
			);
		case 'errored':
			return (
				<span class={`inline-flex ${OUTCOME.errored.text}`}>
					<Icon
						class={OUTCOME.errored.icon}
						label={['The session errored.', ...run.session.errors].join(' ')}
					/>
				</span>
			);
		case 'completed':
			return (
				<span class={run.passed ? 'text-gain' : 'text-loss'}>{formatRate(run.score)}</span>
			);
	}
}

function cellFill(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return CELL.interrupted;
		case 'errored':
			return CELL.errored;
		case 'completed':
			return scoreFill(run.score);
	}
}

function cellTitle(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return `A stop cut ${attemptLabel(run)} off.`;
		case 'errored':
			return `${attemptLabel(run)} errored.`;
		case 'completed':
			return `${attemptLabel(run)} scored ${formatRate(run.score)}.`;
	}
}
