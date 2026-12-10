import {
	conditionLabel,
	triggerName,
	type FinishedRun,
	type RunRecord,
	type Trigger,
} from '@ascendo/core';
import { formatDollars, formatDuration, formatRate, formatSeconds } from '@ascendo/format';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { TONE } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { cn } from 'cn';
import { fsum } from 'd3-array';

import {
	CachedIcon,
	GenerationIcon,
	Outcome,
	DisclosedIcon,
	PessimizedIcon,
	scoreFill,
	StaleIcon,
	TriggerBadge,
} from './marks.tsx';
import type { CaseRow } from './runs.ts';

type GraderOutcome = FinishedRun['graders'][number];

interface AttemptsProps {
	/** The case, which makes the IDs of the popovers unique. */
	readonly id: string;
	readonly row: CaseRow;
	/** The graders of the case, one column each; empty when the score already shows the only grader. */
	readonly graders: readonly string[];
}

/**
 * Every attempt of a case, faceted by condition: the baseline first, then the plugin. The mark of a
 * grader that did not pass opens its votes or its rationale.
 */
export function Attempts({ id, row, graders }: AttemptsProps) {
	const facets = [
		{ condition: 'baseline', runs: row.baseline.runs, expected: [] },
		{ condition: 'plugin', runs: row.runs, expected: row.summary.triggers.expected },
	] as const;
	const outcomes = new Map(
		facets
			.flatMap(({ runs }) => runs)
			.flatMap(run => (run.status === 'interrupted' ? [] : run.graders))
			.map(outcome => [outcome.id, outcome]),
	);
	return (
		<table class="w-full text-sm whitespace-nowrap">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-9 border-b">
					<th class="pr-5 font-medium">Condition</th>
					<th class="pr-5 font-medium">Attempt</th>
					<th class="pr-5 text-right font-medium">Score</th>
					{graders.map(grader => (
						<th
							class="pr-5 font-mono font-normal"
							title={weightText(outcomes.get(grader))}
						>
							{grader}
						</th>
					))}
					<th class="w-full min-w-48 pr-5 font-medium">Triggers</th>
					<th class="pr-5 text-right font-medium">Files</th>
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

/** A sentence that gives the weight of a grader and whether it must pass. */
function weightText(outcome: GraderOutcome | undefined) {
	if (typeof outcome === 'undefined') return '';

	const { weight, required } = outcome;
	return required ? `It weighs ${weight} and must pass.` : `It weighs ${weight}.`;
}

function AttemptRow({ id, run, graders, expected, lead }: AttemptRowProps) {
	const attempt = `${id}-${run.condition}-${run.attempt}`;
	return (
		<tr class={cn('h-9', FACET_ROW)}>
			{lead}
			<td class="pr-5" title={run.status === 'interrupted' ? '' : run.directory}>
				<span class="flex items-center gap-2">
					{run.attempt}
					{run.status === 'interrupted' ? null : (
						<>
							<CachedIcon kind="session" reused={run.reused} />
							<StaleIcon run={run} />
							<PessimizedIcon run={run} />
							<DisclosedIcon run={run} />
						</>
					)}
				</span>
			</td>
			<td class="pr-5 text-right">
				<Score attempt={attempt} run={run} graders={graders} />
			</td>
			{run.status === 'interrupted' ? (
				<td aria-hidden="true" colspan={graders.length + 5} />
			) : (
				<FinishedCells attempt={attempt} run={run} graders={graders} expected={expected} />
			)}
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
					<td class="pr-5">
						{typeof outcome === 'undefined' ? null : (
							<GraderScore attempt={attempt} outcome={outcome} />
						)}
					</td>
				);
			})}
			<td class="pr-5">
				<TriggerBadges run={run} expected={expected} />
			</td>
			<td
				class="pr-5 text-right"
				title={changes.map(({ status, path }) => `${status} \`${path}\``).join('\n')}
			>
				{changes.length}
			</td>
			<td class="pr-5 text-right">{turns}</td>
			<td
				class="pr-5 text-right"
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
	/** The grader columns of the case; empty when the case has one grader. */
	readonly graders: readonly string[];
}

/**
 * The score of an attempt. A case with one grader has no column for it. The score therefore opens the
 * votes or the rationale of that grader.
 */
function Score({ attempt, run, graders }: ScoreProps) {
	const [sole, ...others] = run.status === 'interrupted' ? [] : run.graders;
	return graders.length === 0 && typeof sole !== 'undefined' && others.length === 0 ? (
		<span class="flex items-center justify-end gap-1.5">
			<CachedIcon kind="grade" reused={sole.reused} />
			<Explained attempt={attempt} outcome={sole}>
				<Outcome run={run} />
			</Explained>
		</span>
	) : (
		<Outcome run={run} />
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
	return reason === null ? (
		children
	) : (
		<Popover
			id={`grader-${attempt}-${outcome.id}`}
			label={`Open the rationale of ${outcome.id}.`}
			class="underline decoration-muted-foreground decoration-dotted underline-offset-4"
			trigger={children}
		>
			{reason}
		</Popover>
	);
}

/** The votes of a judge, the rationale of a `.ts` grader, or nothing when a grader wrote none. */
function reasonOf({ votes, rationale }: GraderOutcome) {
	if (typeof votes !== 'undefined') return <Votes votes={votes} />;
	return typeof rationale === 'undefined' ? null : (
		<p class="max-w-lg whitespace-pre-line">{rationale}</p>
	);
}

/** The votes of a judge, one row each. */
function Votes({ votes }: { votes: NonNullable<GraderOutcome['votes']> }) {
	return (
		<table class="w-lg max-w-full text-sm">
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
						<td class="w-full py-2 whitespace-pre-line">{rationale}</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** The triggers of a run: the ones it fired, then the expected ones that stayed silent. */
function TriggerBadges({ run, expected }: { run: FinishedRun; expected: readonly Trigger[] }) {
	const fired = new Set(run.triggers.map(trigger => triggerName(trigger)));
	const wanted = new Set(expected.map(trigger => triggerName(trigger)));
	const badges = [
		...run.triggers.map(trigger => ({
			trigger,
			state: wanted.has(triggerName(trigger)) ? ('fired' as const) : ('unexpected' as const),
		})),
		...expected
			.filter(trigger => !fired.has(triggerName(trigger)))
			.map(trigger => ({ trigger, state: 'silent' as const })),
	];
	return (
		<span class="flex gap-2">
			{badges.map(({ trigger, state }) => (
				<TriggerBadge
					state={state}
					title={`\`${triggerName(trigger)}\` ${outcomeText(state)}`}
				>
					<code>{triggerName(trigger)}</code>
				</TriggerBadge>
			))}
		</span>
	);
}

/** A sentence after the name of a trigger that says what it did in one run. */
function outcomeText(state: 'fired' | 'unexpected' | 'silent') {
	switch (state) {
		case 'fired':
			return 'fired.';
		case 'unexpected':
			return 'fired without being expected.';
		case 'silent':
			return 'was expected but did not fire.';
	}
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
