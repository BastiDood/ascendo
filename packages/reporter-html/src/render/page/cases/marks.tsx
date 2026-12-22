import { formatRate } from '@ascendo/format';
import {
	conditionLabel,
	disclosureText,
	disclosureWarnings,
	excerptLabel,
	pessimizationText,
	pessimizationWarnings,
	type Cause,
	type ChosenGeneration,
	type FinishedRun,
	type RunRecord,
	type Warning,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { Cell, scoreFill } from '@ascendo/ui/score.tsx';
import { badge, TONE_INFO } from '@ascendo/ui/tone.ts';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import {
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

/** One attempt as a cell in the color of its score. */
export function RunCell({ run }: { run: RunRecord }) {
	return <Cell fill={cellFill(run)} title={cellTitle(run)} />;
}

function cellFill(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return CELL_INTERRUPTED;
		case 'errored':
			return CELL_ERRORED;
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

interface GenerationIconProps {
	readonly target?: string;
	readonly condition: RunRecord['condition'];
	/** Absent when a stop cut the condition off before its lookup. */
	readonly generation: ChosenGeneration | undefined;
}

/** The generation of a condition. Its label says why the condition reused its attempts or ran them again. */
export function GenerationIcon({ condition, generation, target }: GenerationIconProps) {
	return (
		<Show when={generation} keyed>
			{generation => {
				const label = generationText(condition, generation);
				const badge = (
					<GenerationBadge reused={generation.reuse.type === 'reused'} label={label} />
				);

				return typeof target === 'undefined' ? (
					badge
				) : (
					<Popover
						id={target}
						label={label}
						class="flex items-center gap-2 @max-case-table:min-h-8.5"
						trigger={
							<>
								<span class="text-muted-foreground @max-xs:hidden @case-table:hidden">
									Cache
								</span>
								{badge}
							</>
						}
					>
						<p class="max-w-sm wrap-anywhere">{label}</p>
					</Popover>
				);
			}}
		</Show>
	);
}

const RERUN = badge({
	class: 'border-current/40 bg-current/10 text-violet-700 dark:bg-current/15 dark:text-violet-300',
});

/** Whether a condition of a case reused its stored attempts or ran them again. */
export function GenerationBadge({ reused, label }: { reused: boolean; label: string }) {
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

function generationText(condition: RunRecord['condition'], { number, reuse }: ChosenGeneration) {
	const label = conditionLabel(condition);
	const ran = `${label} runs in generation ${number}.`;

	switch (reuse.type) {
		case 'reused':
			return `${label} reused generation ${number}. Every observation of its stored attempts holds.`;
		case 'new':
			return `${ran} The lookup found no stored attempt to compare with.`;
		case 'forced':
			return `${ran} A refresh started it.`;
		case 'incomplete': {
			const { completed } = reuse;
			return `${ran} The closest stored generation holds only ${completed} completed ${completed === 1 ? 'attempt' : 'attempts'}.`;
		}
		case 'changed':
			return `${ran} These dependencies changed since the closest stored generation: ${reuse.excerpts.map(excerpt => excerptLabel(excerpt)).join(', ')}.`;
		case 'unreadable':
			return `${ran} The store cannot read the observations of its stored attempts.`;
	}
}

/** The session or a recorded turn that it continues observed a plugin whole. The case lost its reuse by excerpt. */
const PESSIMIZED = 'icon-[lucide--unlink]';

/**
 * Each plugin that the session or a recorded turn observed whole. Its label gives one warning for each
 * plugin and reason of each session. A warning gives its recorded turn where it applies. Each call
 * and each line of an output that caused the warning follows it on a line of its own.
 */
export function PessimizedIcon({ run: { pessimized } }: { run: FinishedRun }) {
	if (pessimized.length === 0) return null;

	const label = pessimizationWarnings(pessimized)
		.map(warning => warningLabel(pessimizationText(warning), warning))
		.toArray();
	return (
		<span class="flex text-caution">
			<Icon class={PESSIMIZED} label={label.join('\n\n')} />
		</span>
	);
}

/** The session or a recorded turn that it continues named scripts that `dangerouslyDeclaredReads` declares. The reuse trusts the declaration. */
const DISCLOSED = 'icon-[lucide--file-key]';

/**
 * Each set of declared scripts that the session or a recorded turn ran. Its label gives one warning
 * for each plugin and set of scripts of each session with its recorded turn and its causes.
 */
export function DisclosedIcon({ run: { disclosed } }: { run: FinishedRun }) {
	if (disclosed.length === 0) return null;

	const label = disclosureWarnings(disclosed)
		.map(warning => warningLabel(disclosureText(warning), warning))
		.toArray();
	return (
		<span class="flex text-muted-foreground">
			<Icon class={DISCLOSED} label={label.join('\n\n')} />
		</span>
	);
}

/** The text of a warning, its recorded turn where it applies, then each call and each line of an output that caused it. */
function warningLabel(text: string, { turn, causes }: Warning) {
	const head = [text];
	if (typeof turn !== 'undefined') head.push(`Recorded turn: ${turn}.`);

	const lines = [head.join(' ')];
	for (const { kind, text } of causes) {
		lines.push(`${causeLabel(kind)}: ${text.trimEnd()}`);
	}
	return lines.join('\n');
}

function causeLabel(kind: Cause['kind']) {
	switch (kind) {
		case 'call':
			return 'Call';
		case 'output':
			return 'Output';
	}
}

/** The outcome of an attempt: its score, or an icon when it has none. */
export function Outcome({ run }: { run: RunRecord }) {
	switch (run.status) {
		case 'interrupted':
			return (
				<span class={cn('inline-flex', OUTCOME_INTERRUPTED_TEXT)}>
					<Icon class={OUTCOME_INTERRUPTED_ICON} label="A stop cut this attempt off." />
				</span>
			);
		case 'errored':
			return (
				<span class={cn('inline-flex', OUTCOME_ERRORED_TEXT)}>
					<Icon
						class={OUTCOME_ERRORED_ICON}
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
