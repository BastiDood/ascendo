import {
	conditionLabel,
	triggerName,
	type FinishedRun,
	type RunRecord,
	type Trigger,
} from '@ascendo/core';
import { formatDollars, formatDuration, formatRate, formatSeconds } from '@ascendo/format';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Votes } from '@ascendo/ui/grader.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { scoreFill } from '@ascendo/ui/score.tsx';
import { TriggerButton, TriggerPanel } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { fsum } from 'd3-array';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import {
	CachedIcon,
	GenerationIcon,
	Outcome,
	DisclosedIcon,
	PessimizedIcon,
	RunCell,
	StaleIcon,
} from './marks.tsx';
import type { CaseRow } from './runs.ts';

type GraderOutcome = FinishedRun['graders'][number];

interface AttemptsProps {
	/** The case, which makes the IDs of the popovers unique. */
	readonly id: string;
	readonly row: CaseRow;
}

/**
 * Every attempt of a case, faceted by condition: the baseline first, then the plugin. The mark of a
 * grader that did not pass opens its votes or its rationale.
 */
export function Attempts({ id, row }: AttemptsProps) {
	const facets = [
		{ condition: 'baseline', runs: row.baseline.runs, expected: [] },
		{ condition: 'plugin', runs: row.runs, expected: row.summary.triggers.expected },
	] as const;
	const runs = facets.flatMap(({ runs: own }) => own);
	const outcomes = new Map(
		runs
			.flatMap(run => (run.status === 'interrupted' ? [] : run.graders))
			.map(outcome => [outcome.id, outcome]),
	);
	// Keep the original grade visible even if there is no completed Plugin Run.
	const graders =
		outcomes.size === 1 &&
		runs.every(
			run =>
				run.status !== 'errored' &&
				(run.status === 'interrupted' || run.graders[0]?.score === run.score),
		)
			? []
			: [...outcomes.keys()];
	return (
		<table class="w-full max-w-5xl text-[0.8125rem] whitespace-nowrap">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-7 border-b">
					<th class="pr-4 font-medium">Condition</th>
					<th class="pr-4 font-medium">Attempt</th>
					<th class="pr-4 text-right font-medium">Score</th>
					{graders.map(grader => (
						<th
							class="pr-4 font-mono font-normal"
							title={weightText(outcomes.get(grader))}
						>
							{grader}
						</th>
					))}
					<th class="pr-4 pl-3 font-medium">Triggers</th>
					<th class="pr-4 text-right font-medium">Files</th>
					<th class="pr-4 text-right font-medium">Turns</th>
					<th class="pr-4 text-right font-medium">Time</th>
					<th class="text-right font-medium">Cost</th>
				</tr>
			</thead>
			{facets.map(facet => (
				<tbody class="empty:hidden">
					{facet.runs.map((run, index) => (
						<AttemptRow
							id={id}
							run={run}
							graders={graders}
							expected={facet.expected}
							lead={
								<Show when={index === 0}>
									<FacetCell span={facet.runs.length}>
										<span class="flex items-center gap-2">
											{conditionLabel(facet.condition)}
											<GenerationIcon
												condition={facet.condition}
												generation={
													row.summary.generations[facet.condition]
												}
											/>
										</span>
									</FacetCell>
								</Show>
							}
						/>
					))}
				</tbody>
			))}
		</table>
	);
}

/** A sentence that gives the weight of a grader and whether it must pass. */
function weightText(outcome: GraderOutcome | undefined) {
	if (typeof outcome === 'undefined') return '';

	const { weight, zeroOnFailure, propagateOnFailure } = outcome;
	const notes = [`Weight ${weight}.`];
	if (zeroOnFailure === true) notes.push('A failure zeros the Run Score.');
	if (propagateOnFailure === true) {
		notes.push('A Plugin failure flags the Case and fails the command.');
	}
	return notes.join(' ');
}

function AttemptRow({ id, run, graders, expected, lead }: AttemptRowProps) {
	const finished = run.status === 'interrupted' ? null : run;
	const attempt = `${id}-${run.condition}-${run.attempt}`;
	return (
		<tr class={FACET_ROW}>
			{lead}
			<td class="pr-4" title={run.status === 'interrupted' ? '' : run.directory}>
				<span class="flex items-center gap-2">
					<RunCell run={run} />
					{run.attempt}
					<Show when={finished} keyed>
						{run => (
							<>
								<CachedIcon kind="session" reused={run.reused} />
								<StaleIcon run={run} />
								<PessimizedIcon run={run} />
								<DisclosedIcon run={run} />
							</>
						)}
					</Show>
				</span>
			</td>
			<td class="pr-4 text-right">
				<Score attempt={attempt} run={run} graders={graders} />
			</td>
			<Show
				when={finished}
				keyed
				fallback={<td aria-hidden="true" colspan={graders.length + 5} />}
			>
				{run => (
					<FinishedCells
						attempt={attempt}
						run={run}
						graders={graders}
						expected={expected}
					/>
				)}
			</Show>
		</tr>
	);
}

interface FinishedCellsProps {
	/** Makes the IDs of the popovers of the attempt unique. */
	readonly attempt: string;
	readonly run: FinishedRun;
	readonly graders: readonly string[];
	readonly expected: readonly Trigger[];
}

function FinishedCells({ attempt, run, graders, expected }: FinishedCellsProps) {
	const {
		changes,
		session: { turns, durationMs, costUsd },
	} = run;
	const outcomes = new Map(run.graders.map(outcome => [outcome.id, outcome]));
	return (
		<>
			{graders.map(grader => {
				const outcome = outcomes.get(grader);
				return (
					<td class="pr-4">
						<Show when={outcome} keyed>
							{outcome => <GraderScore attempt={attempt} outcome={outcome} />}
						</Show>
					</td>
				);
			})}
			<td class="pr-4 pl-3">
				<AttemptTriggers id={attempt} run={run} expected={expected} />
			</td>
			<td
				class="pr-4 text-right"
				title={changes.map(({ status, path }) => `${status} \`${path}\``).join('\n')}
			>
				{changes.length}
			</td>
			<td class="pr-4 text-right">{turns}</td>
			<td
				class="pr-4 text-right"
				title={
					typeof durationMs === 'undefined'
						? ''
						: formatSeconds(Math.round(durationMs / 1000))
				}
			>
				{typeof durationMs === 'undefined'
					? null
					: formatDuration(Math.round(durationMs / 1000))}
			</td>
			<td class="text-right" title={typeof costUsd === 'undefined' ? '' : judgeCostText(run)}>
				{typeof costUsd === 'undefined' ? null : formatDollars(costUsd)}
			</td>
		</>
	);
}

/** What the votes of the judges on an attempt cost besides the attempt; empty unless each has a price. */
function judgeCostText({ judgeSessions }: FinishedRun) {
	const costs = judgeSessions.reduce<number[]>((priced, { session }) => {
		if (typeof session.costUsd === 'number') priced.push(session.costUsd);
		return priced;
	}, []);
	if (costs.length === 0 || costs.length < judgeSessions.length) return '';

	const total = formatDollars(fsum(costs));
	return costs.length === 1
		? `Its judge vote cost ${total} more.`
		: `Its ${costs.length} judge votes cost ${total} more.`;
}

interface ScoreProps {
	readonly attempt: string;
	readonly run: RunRecord;
	/** The grader columns of the case; empty when the Run Score already shows the only grade. */
	readonly graders: readonly string[];
}

/**
 * The score of an attempt. When the only grade shares this column, the score opens the
 * votes or the rationale of that grader.
 */
function Score({ attempt, run, graders }: ScoreProps) {
	const sole =
		run.status !== 'interrupted' && graders.length === 0 && run.graders.length === 1
			? run.graders[0]
			: null;
	return (
		<Show when={sole} keyed fallback={<Outcome run={run} />}>
			{sole => (
				<span class="flex items-center justify-end gap-1.5">
					<CachedIcon kind="grade" reused={sole.reused} />
					<Explained attempt={attempt} outcome={sole}>
						<Outcome run={run} />
					</Explained>
				</span>
			)}
		</Show>
	);
}

/** A grader score with the dot of its color. */
function GraderScore({ attempt, outcome }: { attempt: string; outcome: GraderOutcome }) {
	const { score, reused } = outcome;
	return (
		<span class="flex items-center gap-1.5">
			<Explained attempt={attempt} outcome={outcome}>
				<span class="flex items-center gap-1.5">
					<span class={cn('size-2.5 rounded-full', scoreFill(score))} />
					{formatRate(score)}
				</span>
			</Explained>
			<CachedIcon kind="grade" reused={reused} />
		</span>
	);
}

interface ExplainedProps {
	/** The attempt of the grader, which makes the ID of the popover unique. */
	readonly attempt: string;
	readonly outcome: GraderOutcome;
	readonly children: JSX.Element;
}

/** A mark of a grader that did not pass opens its votes or its rationale; any other stays as it is. */
function Explained({ attempt, outcome, children }: ExplainedProps) {
	const reason = outcome.score < 1 ? reasonOf(outcome) : null;
	return (
		<Show when={reason !== null} fallback={children}>
			<Popover
				id={`grader-${attempt}-${outcome.id}`}
				label={`Open the rationale of ${outcome.id}.`}
				class="underline decoration-muted-foreground decoration-dotted underline-offset-4"
				trigger={children}
			>
				{reason}
			</Popover>
		</Show>
	);
}

/** The votes of a judge, the rationale of a `.ts` grader, or nothing when a grader wrote none. */
function reasonOf({ votes, rationale }: GraderOutcome) {
	if (typeof votes !== 'undefined') return <Votes votes={votes} />;
	return typeof rationale === 'undefined' ? null : (
		<p class="max-w-lg whitespace-pre-line">{rationale}</p>
	);
}

/** A single run contributes one opportunity for each expected trigger. */
function AttemptTriggers({
	id,
	run,
	expected,
}: {
	id: string;
	run: FinishedRun;
	expected: readonly Trigger[];
}) {
	const fired = new Set(run.triggers.map(trigger => triggerName(trigger)));
	const results = expected.map(trigger => {
		const name = triggerName(trigger);
		return { name, fired: Number(fired.delete(name)) };
	});
	const props = {
		id: `attempt-triggers-${id}`,
		runs: 1,
		results: [
			...results,
			...Array.from(fired, name => ({ name, fired: 1, unexpected: true as const })),
		],
	};
	return (
		<>
			<TriggerButton {...props} />
			<TriggerPanel {...props} />
		</>
	);
}

interface AttemptRowProps {
	readonly id: string;
	readonly run: RunRecord;
	readonly graders: readonly string[];
	/** The triggers that the run should fire; a baseline run fires none of the plugin. */
	readonly expected: readonly Trigger[];
	/** The cell of the facet, which only its first row carries. */
	readonly lead: JSX.Element;
}
