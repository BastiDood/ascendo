import { formatRate } from '@ascendo/format';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { Badge } from './badge.tsx';
import { Popover } from './popover.tsx';
import { scoreFill, UNAVAILABLE_MARK } from './score.tsx';
import {
	ELEVATED_BADGE,
	UNRESOLVED,
	TONE_POSITIVE,
	TONE_CAUTION,
	TONE_NEUTRAL,
	TONE_NEGATIVE,
} from './tone.ts';

interface Vote {
	readonly value: boolean | null;
	readonly rationale: string;
}

interface GraderScoreProps {
	readonly attempt: string;
	readonly grader: string;
	/** Null distinguishes Unavailable Evidence from a measured zero. */
	readonly score: number | null;
	readonly votes?: readonly Vote[];
	readonly rationale?: string;
}

export function GraderScore({ attempt, grader, score, votes, rationale }: GraderScoreProps) {
	const mark =
		score === null ? (
			<DecisionBadge decision="unavailable" />
		) : (
			<span class="flex items-center gap-1.5">
				<span class={cn('size-2.5 rounded-full', scoreFill(score))} />
				{formatRate(score)}
			</span>
		);

	if (score === 1 && typeof votes === 'undefined') return mark;

	let details: JSX.Element;
	if (typeof votes !== 'undefined') {
		details = <Votes votes={votes} />;
	} else if (typeof rationale !== 'string') {
		return mark;
	} else if (score === null) {
		details = <p class="max-w-lg whitespace-pre-line text-pretty wrap-anywhere">{rationale}</p>;
	} else {
		details = (
			<div class="max-w-lg">
				<ScoreRationale score={score} label={formatRate(score)} text={rationale} />
			</div>
		);
	}
	return (
		<Popover
			id={`grader-${attempt}-${grader}`}
			label={
				score === null
					? `Open why ${grader} is unavailable.`
					: `Open the rationale of ${grader}.`
			}
			class="underline decoration-muted-foreground decoration-dotted underline-offset-4"
			trigger={mark}
		>
			{details}
		</Popover>
	);
}

/** Preserve the Judge's Vote order. */
export function Votes({ votes }: { votes: readonly Vote[] }) {
	return (
		<ul class="grid max-w-lg grid-cols-[max-content_minmax(0,1fr)] gap-x-3 divide-y text-sm *:col-span-full *:grid *:grid-cols-subgrid *:items-start *:py-2 *:last:pb-0 [&>li>:first-child]:mt-0.5 [&>li>:first-child]:justify-self-start">
			<For each={votes}>
				{({ value, rationale }) => {
					let decision: Decision;
					switch (value) {
						case true:
							decision = 'pass';
							break;
						case false:
							decision = 'fail';
							break;
						case null:
							decision = 'unavailable';
							break;
					}
					return (
						<li>
							<DecisionBadge decision={decision} />
							<span class="min-w-0 whitespace-pre-line text-pretty wrap-anywhere text-foreground">
								{rationale}
							</span>
						</li>
					);
				}}
			</For>
		</ul>
	);
}

export function ScoreRationale({
	score,
	label,
	text,
}: {
	score: number;
	label: string;
	text: string | undefined;
}) {
	return (
		<p class="flex items-start gap-1.5 *:first:shrink-0">
			<span aria-hidden="true" class="flex h-lh items-center" title={label}>
				<span class={cn('size-2.5 rounded-full', scoreFill(score))} />
			</span>
			<span class="min-w-0 whitespace-pre-line text-pretty wrap-anywhere text-muted-foreground">
				<span class="sr-only">{label} </span>
				{text}
			</span>
		</p>
	);
}

type Decision = keyof typeof decisionStyle.variants.decision;
const decisionStyle = tv({
	slots: { badge: 'capitalize', icon: '' },
	variants: {
		decision: {
			pass: { badge: TONE_POSITIVE, icon: 'size-2 rounded-full bg-score-pass' },
			fail: { badge: TONE_NEGATIVE, icon: 'size-2 rounded-full bg-score-fail' },
			passed: { badge: TONE_POSITIVE, icon: 'icon-[lucide--check]' },
			failed: { badge: TONE_NEGATIVE, icon: 'icon-[lucide--circle-x]' },
			unresolved: { badge: ELEVATED_BADGE, icon: UNRESOLVED },
			unavailable: {
				badge: TONE_CAUTION,
				icon: UNAVAILABLE_MARK,
			},
			cleared: { badge: TONE_NEUTRAL, icon: 'icon-[lucide--minus]' },
		},
	},
});

interface DecisionProps {
	readonly decision: Decision | 'unattainable';
	readonly explanation?: string | undefined;
	readonly class?: string;
}

export function DecisionBadge({ decision, explanation, class: classes }: DecisionProps) {
	const { badge, icon } = decisionStyle({
		decision: decision === 'unattainable' ? 'failed' : decision,
	});
	return (
		<Badge class={badge({ class: classes })} icon={icon()} title={explanation}>
			{decision}
			<Show when={explanation}>
				<span class="sr-only">{explanation}</span>
			</Show>
		</Badge>
	);
}
