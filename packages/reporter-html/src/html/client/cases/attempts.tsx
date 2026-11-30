import { triggerName, type FinishedRun, type RunRecord } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { FACET_ROW, FacetCell } from '#html/client/ui/facet.tsx';
import { formatDollars, formatRate, scoreFill, TONE } from '#html/client/ui/format.ts';
import { Icon } from '#html/client/ui/icon.tsx';
import { Popover } from '#html/client/ui/popover.tsx';

import { armLabel, shortName, type CaseRow } from './runs.ts';
import { votesOf } from './votes.ts';

type GraderOutcome = FinishedRun['graders'][number];

interface AttemptsProps {
	/** The case, which makes the IDs of the popovers unique. */
	readonly id: string;
	readonly runs: CaseRow['runs'];
	readonly graders: readonly string[];
	/** The expected triggers, which only a treatment run can fire. */
	readonly expected: readonly string[];
}

/**
 * Every attempt of a case, faceted by arm: the control first, then the treatment. A grader that did
 * not pass opens its rationale.
 */
export function Attempts({ id, runs, graders, expected }: AttemptsProps) {
	const facets = [
		{ arm: 'baseline', runs: runs.baseline, expected: [] },
		{ arm: 'plugin', runs: runs.plugin, expected },
	] as const;
	return (
		<table class="w-full text-sm whitespace-nowrap">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-9 border-b">
					<th class="pr-5 font-medium">Arm</th>
					<th class="pr-5 font-medium">Attempt</th>
					<th class="pr-5 text-right font-medium">Score</th>
					{graders.map(grader => (
						<th class="pr-5 font-mono font-normal" title={graderTitle(runs, grader)}>
							{grader}
						</th>
					))}
					<th class="w-full pr-5 font-medium">Triggers</th>
					<th class="pr-5 text-right font-medium">Turns</th>
					<th class="pr-5 text-right font-medium">Time</th>
					<th class="text-right font-medium">Cost</th>
				</tr>
			</thead>
			{facets.map(facet =>
				facet.runs.length === 0 ? null : (
					<tbody>
						{facet.runs.map((run, index) => (
							<AttemptRow
								id={id}
								run={run}
								graders={graders}
								expected={facet.expected}
								lead={
									index === 0 ? (
										<FacetCell
											label={armLabel(facet.arm)}
											span={facet.runs.length}
										/>
									) : null
								}
							/>
						))}
					</tbody>
				),
			)}
		</table>
	);
}

/** The weight of a grader, and whether it is required, as its first outcome gives them. */
function graderTitle({ plugin, baseline }: CaseRow['runs'], grader: string) {
	const outcome = [...baseline, ...plugin]
		.flatMap(run => (run.status === 'interrupted' ? [] : run.graders))
		.find(({ id }) => id === grader);
	if (typeof outcome === 'undefined') return '';
	return outcome.required ? `Weight ${outcome.weight}. Required.` : `Weight ${outcome.weight}.`;
}

interface AttemptRowProps {
	readonly id: string;
	readonly run: RunRecord;
	readonly graders: readonly string[];
	readonly expected: readonly string[];
	/** The cell of the facet, which only its first row carries. */
	readonly lead: JSX.Element;
}

function AttemptRow({ id, run, graders, expected, lead }: AttemptRowProps) {
	return (
		<tr class={`h-9 ${FACET_ROW}`}>
			{lead}
			<td class="pr-5" title={run.status === 'interrupted' ? '' : run.directory}>
				<span class="flex items-center gap-2">
					{run.attempt}
					{run.status === 'interrupted' ? null : (
						<span class="flex gap-1.5 text-muted-foreground">
							<CachedIcons run={run} />
						</span>
					)}
				</span>
			</td>
			<td class="pr-5 text-right">
				<Outcome run={run} />
			</td>
			{run.status === 'interrupted' ? (
				<td class="text-muted-foreground" colspan={graders.length + 4}>
					Cut Off by the Stop
				</td>
			) : (
				<FinishedCells
					id={`${id}-${run.arm}-${run.attempt}`}
					run={run}
					graders={graders}
					expected={expected}
				/>
			)}
		</tr>
	);
}

interface FinishedCellsProps {
	readonly id: string;
	readonly run: FinishedRun;
	readonly graders: readonly string[];
	readonly expected: readonly string[];
}

function FinishedCells({ id, run, graders, expected }: FinishedCellsProps) {
	const { turns, durationMs, costUsd } = run.session;
	return (
		<>
			{graders.map(grader => {
				const outcome = run.graders.find(candidate => candidate.id === grader);
				return (
					<td class="pr-5">
						{typeof outcome === 'undefined' ? null : (
							<GraderScore id={`grader-${id}-${grader}`} outcome={outcome} />
						)}
					</td>
				);
			})}
			<td class="pr-5">
				<TriggerBadges run={run} expected={expected} />
			</td>
			<td class="pr-5 text-right">{turns}</td>
			<td class="pr-5 text-right">
				{typeof durationMs === 'undefined' ? null : `${Math.round(durationMs / 1000)} s`}
			</td>
			<td class="text-right">
				{typeof costUsd === 'undefined' ? null : formatDollars(costUsd)}
			</td>
		</>
	);
}

/** The marks of what an attempt took from the store; a new run shows none. */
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
function CachedIcons({ run: { reused } }: { run: FinishedRun }) {
	switch (reused) {
		case 'none':
			return null;
		case 'session':
			return <Icon class={CACHED.session.icon} label={CACHED.session.label} />;
		case 'grade':
			return (
				<>
					<Icon class={CACHED.session.icon} label={CACHED.session.label} />
					<Icon class={CACHED.grades.icon} label={CACHED.grades.label} />
				</>
			);
	}
}

/** A grader score; one that did not pass opens its rationale. */
function GraderScore({ id, outcome }: { id: string; outcome: GraderOutcome }) {
	const { score, rationale } = outcome;
	const shown = (
		<>
			<span class={`size-2.5 rounded-full ${scoreFill(score)}`} />
			<span>{formatRate(score)}</span>
		</>
	);
	return score < 1 && typeof rationale !== 'undefined' ? (
		<Popover
			id={id}
			label={`Open the rationale of ${outcome.id}.`}
			class="flex items-center gap-1.5 underline decoration-muted-foreground decoration-dotted underline-offset-4"
			trigger={shown}
		>
			<Rationale text={rationale} />
		</Popover>
	) : (
		<span class="flex items-center gap-1.5">{shown}</span>
	);
}

/** The votes of a judge, one row each; the rationale of another grader as it is. */
function Rationale({ text }: { text: string }) {
	const votes = votesOf(text);
	return votes.length === 0 ? (
		<p class="max-w-md whitespace-pre-line">{text}</p>
	) : (
		<table class="text-sm">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-8 border-b">
					<th class="pr-4 text-right font-medium">Vote</th>
					<th class="pr-4 font-medium">Verdict</th>
					<th class="font-medium">Rationale</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border">
				{votes.map(({ verdict, rationale }, index) => (
					<tr class="align-baseline">
						<td class="py-2 pr-4 text-right">{index + 1}</td>
						<td class="py-2 pr-4">
							<span class={verdict === 'PASS' ? TONE.positive : TONE.negative}>
								{verdict}
							</span>
						</td>
						<td class="max-w-md py-2 whitespace-pre-line">{rationale}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** The triggers of a run: the expected ones that fired, the ones that fired unexpected, and the silent ones. */
function TriggerBadges({ run, expected }: { run: FinishedRun; expected: readonly string[] }) {
	const fired = run.triggers.map(trigger => triggerName(trigger));
	const silent = expected.filter(name => !fired.includes(name));
	return (
		<span class="flex gap-2">
			{fired.map(name =>
				expected.includes(name) ? (
					<span class={`${TONE.positive} font-mono`} title={`${name} fired.`}>
						<span class="icon-[lucide--zap]" />
						{shortName(name)}
					</span>
				) : (
					<span
						class={`${TONE.negative} font-mono`}
						title={`${name} fired without being expected.`}
					>
						<span class="icon-[lucide--triangle-alert]" />
						{shortName(name)}
					</span>
				),
			)}
			{silent.map(name => (
				<span
					class={`${TONE.caution} font-mono`}
					title={`${name} was expected but did not fire.`}
				>
					<span class="icon-[lucide--zap-off]" />
					{shortName(name)}
				</span>
			))}
		</span>
	);
}

/** The outcome of an attempt: its score, or an icon when it has none. */
function Outcome({ run }: { run: RunRecord }) {
	switch (run.status) {
		case 'interrupted':
			return (
				<span class="inline-flex text-amber-600 dark:text-amber-400">
					<Icon class="icon-[lucide--circle-pause]" label="A stop cut this run off." />
				</span>
			);
		case 'errored':
			return (
				<span class="inline-flex text-loss">
					<Icon
						class="icon-[lucide--circle-x]"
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
