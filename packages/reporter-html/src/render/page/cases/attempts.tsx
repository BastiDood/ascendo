import { formatDollars, formatDuration, formatRate, formatSeconds } from '@ascendo/format';
import {
	conditionLabel,
	triggerName,
	type FinishedRun,
	type GraderComparison,
	type FailureRate,
	type RunRecord,
	type Trigger,
} from '@ascendo/reporter';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Votes } from '@ascendo/ui/grader.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover, PopoverButton } from '@ascendo/ui/popover.tsx';
import { scoreFill } from '@ascendo/ui/score.tsx';
import { TriggerPanel, TriggerSummary, triggerTotals } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { fsum } from 'd3-array';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT, PILL_BUTTON } from '#render/page/ui/marks.ts';

import { DETAIL_TABLE } from './diagnostics.tsx';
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
	readonly graders: readonly GraderComparison[];
}

/**
 * Every attempt of a case, faceted by condition: the baseline first, then the plugin. The mark of a
 * grader that did not pass opens its votes or its rationale.
 */
export function Attempts({ id, row, graders }: AttemptsProps) {
	const limits = new Map<string, FailureRate>();
	for (const { id: grader, allowance } of graders) {
		if (typeof allowance === 'undefined' || allowance.decision === 'cleared') continue;
		limits.set(grader, allowance.maxFailureRate);
	}

	const facets = [
		{ condition: 'baseline', runs: row.baseline.runs, expected: [] },
		{ condition: 'plugin', runs: row.runs, expected: row.summary.triggers.expected },
	] as const;

	const columns = new Set<AttemptColumn>();
	for (const { runs, expected } of facets) {
		for (const run of runs) {
			if (run.status === 'interrupted') continue;

			columns.add('files');
			if (expected.length > 0 || run.triggers.length > 0) columns.add('triggers');
			if (typeof run.session.turns === 'number') columns.add('turns');
			if (typeof run.session.durationMs === 'number') columns.add('time');
			if (typeof run.session.costUsd === 'number') columns.add('cost');
		}
	}

	return (
		<div class="text-xs">
			<table
				class={cn(
					DETAIL_TABLE,
					'attempt-summary w-full text-[0.8125rem] max-sm:[&_tr]:grid-cols-2',
				)}
			>
				<thead class="text-left text-xs">
					<tr class="h-7 border-b">
						<th class="pr-4 font-semibold">Condition</th>
						<th class="pr-4 font-semibold">Attempt</th>
						<th class="pr-4 text-right font-semibold">Score</th>
						<Show when={columns.has('triggers')}>
							<th class="pr-4 pl-3 font-semibold">Triggers</th>
						</Show>
						<Show when={columns.has('files')}>
							<th class="pr-4 text-right font-semibold">Files</th>
						</Show>
						<Show when={columns.has('turns')}>
							<th class="pr-4 text-right font-semibold">Turns</th>
						</Show>
						<Show when={columns.has('time')}>
							<th class="pr-4 text-right font-semibold">Time</th>
						</Show>
						<Show when={columns.has('cost')}>
							<th class="text-right font-semibold">Cost</th>
						</Show>
					</tr>
				</thead>
				<For each={facets}>
					{facet => (
						<tbody class="empty:hidden">
							<For each={facet.runs}>
								{(run, index) => (
									<AttemptRow
										columns={columns}
										id={id}
										run={run}
										expected={facet.expected}
										lead={
											<Show when={index() === 0}>
												<FacetCell span={facet.runs.length}>
													<span class="flex items-center gap-2">
														{conditionLabel(facet.condition)}
														<GenerationIcon
															condition={facet.condition}
															generation={
																row.summary.generations[
																	facet.condition
																]
															}
														/>
													</span>
												</FacetCell>
											</Show>
										}
									/>
								)}
							</For>
						</tbody>
					)}
				</For>
			</table>
			<For each={facets}>
				{({ condition, runs }) => (
					<Grades id={id} condition={condition} runs={runs} limits={limits} />
				)}
			</For>
		</div>
	);
}

/** A grade from an errored Attempt remains inspectable but contributes to neither aggregate. */
function Grades({
	limits,
	id,
	condition,
	runs,
}: {
	id: string;
	condition: RunRecord['condition'];
	runs: readonly RunRecord[];
	limits: ReadonlyMap<string, FailureRate>;
}) {
	const grades = new Map<string, { settings: string; samples: Map<number, GraderOutcome> }>();
	const attempts: FinishedRun[] = [];
	for (const run of runs) {
		if (run.status === 'interrupted' || run.graders.length === 0) continue;
		attempts.push(run);
		for (const outcome of run.graders) {
			grades
				.getOrInsertComputed(outcome.id, () => ({
					settings: weightText(outcome, limits.get(outcome.id)),
					samples: new Map<number, GraderOutcome>(),
				}))
				.samples.set(run.attempt, outcome);
		}
	}

	return (
		<Show when={grades.size > 0}>
			<table class="mt-3 w-full text-xs tabular-nums">
				<thead class="border-b text-left">
					<tr class="h-7 *:font-semibold">
						<th scope="col" class="pr-4">
							{conditionLabel(condition)} Graders
						</th>
						<th scope="colgroup" colspan={attempts.length}>
							Scores by Attempt
						</th>
					</tr>
				</thead>
				<tbody>
					{Array.from(grades, ([grader, { samples, settings }]) => (
						<tr class={FACET_ROW}>
							<th
								scope="row"
								class="min-w-28 pr-4 text-left font-normal wrap-anywhere"
							>
								<code title={settings}>{grader}</code>
							</th>
							<For each={attempts}>
								{run => (
									<td class="whitespace-nowrap not-last:border-r not-last:border-border/60 not-last:pr-2 not-first-of-type:pl-2">
										<Show when={samples.get(run.attempt)} keyed>
											{outcome => (
												<span
													class="flex items-center gap-1.5"
													aria-label={`${conditionLabel(condition)} Attempt ${run.attempt}`}
												>
													<span class="text-muted-foreground">
														#{run.attempt}
													</span>
													<Show when={run.status === 'errored'}>
														<Icon
															class={cn(
																OUTCOME_ERRORED_ICON,
																OUTCOME_ERRORED_TEXT,
															)}
															label="Errored Attempt"
														/>
													</Show>
													<GraderScore
														attempt={`${id}-${condition}-${run.attempt}`}
														outcome={outcome}
													/>
												</span>
											)}
										</Show>
									</td>
								)}
							</For>
						</tr>
					))}
				</tbody>
			</table>
		</Show>
	);
}

function AttemptRow({ columns, id, run, expected, lead }: AttemptRowProps) {
	const finished = run.status === 'interrupted' ? null : run;
	const attempt = `${id}-${run.condition}-${run.attempt}`;
	return (
		<tr class={FACET_ROW}>
			{lead}
			<td
				class="pr-4"
				aria-label={`${conditionLabel(run.condition)} Attempt ${run.attempt}`}
				title={finished?.directory}
			>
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
			<td data-label="Score" class="pr-4 text-right">
				<Outcome run={run} />
			</td>
			<Show when={finished} keyed>
				{run => (
					<FinishedCells
						columns={columns}
						attempt={attempt}
						run={run}
						expected={expected}
					/>
				)}
			</Show>
		</tr>
	);
}

function FinishedCells({ columns, attempt, run, expected }: FinishedCellsProps) {
	const {
		changes,
		session: { turns, durationMs, costUsd },
	} = run;

	let duration: string | undefined;
	let timeTitle: string | undefined;
	if (typeof durationMs === 'number') {
		const seconds = Math.round(durationMs / 1000);
		duration = formatDuration(seconds);
		timeTitle = formatSeconds(seconds);
	}

	let cost: string | undefined;
	let costTitle: string | undefined;
	if (typeof costUsd === 'number') {
		cost = formatDollars(costUsd);
		costTitle = judgeCostText(run);
	}

	return (
		<>
			<Show when={columns.has('triggers')}>
				<td class="pr-4 pl-3 max-sm:col-span-full" data-label="Triggers">
					<AttemptTriggers id={attempt} run={run} expected={expected} />
				</td>
			</Show>
			<Show when={columns.has('files')}>
				<td
					data-label="Files"
					class="pr-4 text-right"
					title={changes.map(({ status, path }) => `${status} \`${path}\``).join('\n')}
				>
					{changes.length}
				</td>
			</Show>
			<Show when={columns.has('turns')}>
				<td data-label="Turns" class="pr-4 text-right">
					{turns}
				</td>
			</Show>
			<Show when={columns.has('time')}>
				<td data-label="Time" class="pr-4 text-right" title={timeTitle}>
					{duration}
				</td>
			</Show>
			<Show when={columns.has('cost')}>
				<td data-label="Cost" class="text-right" title={costTitle}>
					{cost}
				</td>
			</Show>
		</>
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
	if (results.length === 0 && fired.size === 0) return null;

	const extras = Array.from(fired, name => ({ name, fired: 1, unexpected: true as const }));
	return (
		<span class="flex items-center gap-1">
			<For each={[results, extras]}>
				{group => {
					if (group.length === 0) return null;

					const kind = group === results ? 'Expected' : 'Unexpected';
					const target = `attempt-triggers-${kind}-${id}`;
					return (
						<>
							<PopoverButton
								id={target}
								label={`${kind} Triggers for ${conditionLabel(run.condition)} Attempt ${run.attempt}`}
								class={cn(PILL_BUTTON, 'min-h-7')}
								trigger={<TriggerSummary {...triggerTotals(group, 1)} />}
							/>
							<TriggerPanel id={target} results={group} runs={1} />
						</>
					);
				}}
			</For>
		</span>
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

function GraderScore({
	attempt,
	outcome: { score, reused, id, votes, rationale },
}: {
	attempt: string;
	outcome: GraderOutcome;
}) {
	return (
		<span class="flex items-center gap-1.5">
			<Explained attempt={attempt} id={id} score={score} votes={votes} rationale={rationale}>
				<span class="flex items-center gap-1.5">
					<span class={cn('size-2.5 rounded-full', scoreFill(score))} />
					{formatRate(score)}
				</span>
			</Explained>
			<CachedIcon kind="grade" reused={reused} />
		</span>
	);
}

/** A sentence that gives the weight of a grader and whether it must pass. */
function weightText(
	{ weight, zeroOnFailure }: GraderOutcome,
	maxFailureRate: FailureRate | undefined,
) {
	const notes = [`Weight ${weight}.`];
	if (zeroOnFailure) notes.push('A failure zeros the Run Score.');
	if (typeof maxFailureRate !== 'undefined') {
		notes.push(
			`Maximum Plugin failure rate: ${maxFailureRate.failures}/${maxFailureRate.per}.`,
		);
	}

	return notes.join(' ');
}

/** A mark of a grader that did not pass opens its votes or its rationale; any other stays as it is. */
function Explained({ attempt, id, score, votes, rationale, children }: ExplainedProps) {
	const explained =
		score < 1 && (typeof votes !== 'undefined' || typeof rationale !== 'undefined');
	return (
		<Show when={explained} fallback={children}>
			<Popover
				id={`grader-${attempt}-${id}`}
				label={`Open the rationale of ${id}.`}
				class="underline decoration-muted-foreground decoration-dotted underline-offset-4"
				trigger={children}
			>
				<Show
					when={votes}
					keyed
					fallback={<p class="max-w-lg wrap-anywhere whitespace-pre-line">{rationale}</p>}
				>
					{votes => <Votes votes={votes} />}
				</Show>
			</Popover>
		</Show>
	);
}

type AttemptColumn = 'files' | 'triggers' | 'turns' | 'time' | 'cost';

interface FinishedCellsProps {
	readonly columns: ReadonlySet<AttemptColumn>;
	/** Makes the IDs of the popovers of the attempt unique. */
	readonly attempt: string;
	readonly run: FinishedRun;
	readonly expected: readonly Trigger[];
}

interface ExplainedProps {
	/** The attempt of the grader, which makes the ID of the popover unique. */
	readonly attempt: string;
	readonly id: string;
	readonly score: number;
	readonly votes: GraderOutcome['votes'];
	readonly rationale: GraderOutcome['rationale'];
	readonly children: JSX.Element;
}

interface AttemptRowProps {
	readonly columns: ReadonlySet<AttemptColumn>;
	readonly id: string;
	readonly run: RunRecord;
	/** The triggers that the run should fire; a baseline run fires none of the plugin. */
	readonly expected: readonly Trigger[];
	/** The cell of the facet, which only its first row carries. */
	readonly lead: JSX.Element;
}
