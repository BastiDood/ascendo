import { formatDollars, formatDuration, formatRate, formatSeconds } from '@ascendo/format';
import {
	conditionLabel,
	triggerName,
	isReused,
	ownMessage,
	knownTotal,
	sessionTotal,
	type FinishedRun,
	type RunRecord,
	type TriggerReading,
} from '@ascendo/reporter';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { ScoreRationale, Votes } from '@ascendo/ui/grader.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover, PopoverButton } from '@ascendo/ui/popover.tsx';
import { scoreFill, UnavailableMark } from '@ascendo/ui/score.tsx';
import { TriggerPanel, TriggerSummary, triggerTotals } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT, PILL_BUTTON } from '#render/page/ui/marks.ts';

import { CachedIcon, ReuseIcon, Outcome, RunCell, StaleIcon } from './marks.tsx';
import type { CaseRow } from './runs.ts';
import { DisclosedIcon, PessimizedIcon } from './warnings.tsx';

type GraderOutcome = FinishedRun['graders'][number];

interface Facet {
	readonly condition: RunRecord['condition'];
	readonly runs: readonly RunRecord[];
	readonly declared: Declared;
}

type Declared = Pick<TriggerReading, 'checked' | 'expected'>;
const UNCHECKED: Declared = { checked: [], expected: [] };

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
	const facets: readonly Facet[] = [
		// A Baseline Run loads no Plugin. Nothing checks its Triggers.
		{ condition: 'baseline', runs: row.baseline.runs, declared: UNCHECKED },
		{ condition: 'plugin', runs: row.runs, declared: row.summary.triggers },
	];

	const columns = new Set<AttemptColumn>();
	for (const { runs, declared } of facets) {
		for (const run of runs) {
			if (run.status === 'interrupted') continue;

			columns.add('files');
			const { expected, checked } = declared;
			const message = ownMessage(run);
			if (
				expected.length > 0 ||
				message?.triggers.some(({ kind }) => checked.includes(kind)) === true
			) {
				columns.add('triggers');
			}
			if (typeof sessionTotal(run, 'turns') === 'number') columns.add('turns');
			if (typeof sessionTotal(run, 'durationMs') === 'number') columns.add('time');
			if (typeof sessionTotal(run, 'costUsd') === 'number') columns.add('cost');
		}
	}

	// The same labels head the desktop table and each narrow Condition grid.
	const headings = (
		<>
			<th class="pr-4 font-semibold">Attempt</th>
			<th class="pr-4 text-right font-semibold">Score</th>
			<Show when={columns.has('triggers')}>
				<th data-label="Triggers" class="pr-4 pl-3 font-semibold">
					Triggers
				</th>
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
		</>
	);
	return (
		<div class="text-xs">
			<table class="attempt-summary w-full whitespace-nowrap text-[0.8125rem] @max-2xl/detail:block @max-2xl/detail:text-xs @2xl/detail:[&_tr]:h-9.5">
				<thead class="text-left text-xs @max-2xl/detail:sr-only">
					<tr class="h-7 border-b">
						<th class="pr-4 font-semibold">Condition</th>
						{headings}
					</tr>
				</thead>
				<For each={facets}>
					{facet => (
						<tbody
							class={cn(
								'empty:hidden',
								'@max-2xl/detail:relative @max-2xl/detail:grid @max-2xl/detail:grid-flow-col @max-2xl/detail:grid-cols-[max-content] @max-2xl/detail:auto-cols-[minmax(max-content,1fr)]',
								'@max-2xl/detail:grid-rows-[repeat(7,auto)] @max-2xl/detail:pt-8 @max-2xl/detail:mb-3.5 @max-2xl/detail:overflow-x-auto',
								'@max-2xl/detail:[&_th[scope=rowgroup]]:absolute @max-2xl/detail:[&_th[scope=rowgroup]]:top-0 @max-2xl/detail:[&_th[scope=rowgroup]]:left-0',
								'@max-2xl/detail:[&:not(:has(td[data-label=Triggers]:not(:empty)))_[data-label=Triggers]]:hidden!',
							)}
						>
							<For each={facet.runs}>
								{(run, index) => (
									<AttemptRow
										columns={columns}
										id={id}
										run={run}
										declared={facet.declared}
										lead={
											<Show when={index() === 0}>
												<FacetCell span={facet.runs.length}>
													<span class="flex items-center gap-2">
														<ReuseIcon
															condition={facet.condition}
															reuse={
																row.summary.reuse[facet.condition]
															}
														/>
														{conditionLabel(facet.condition)}
													</span>
												</FacetCell>
											</Show>
										}
									/>
								)}
							</For>
							<Show when={facet.runs.length > 0}>
								<tr
									aria-hidden="true"
									class={cn(
										'attempt-labels hidden @max-2xl/detail:sticky @max-2xl/detail:left-0 @max-2xl/detail:order-first @max-2xl/detail:bg-popover @max-2xl/detail:text-muted-foreground',
										ATTEMPT_COLUMN,
										'@max-2xl/detail:*:justify-start @max-2xl/detail:*:font-normal @max-2xl/detail:*:pr-1.5 @max-xs/detail:*:pr-0.5',
									)}
								>
									{headings}
								</tr>
							</Show>
						</tbody>
					)}
				</For>
			</table>
			<For each={facets}>
				{({ condition, runs }) => <Grades id={id} condition={condition} runs={runs} />}
			</For>
		</div>
	);
}

/** A grade from an errored Attempt remains inspectable but contributes to neither aggregate. */
function Grades({
	id,
	condition,
	runs,
}: {
	id: string;
	condition: RunRecord['condition'];
	runs: readonly RunRecord[];
}) {
	const grades = new Map<string, { settings: string; samples: Map<number, GraderOutcome> }>();
	const attempts: FinishedRun[] = [];
	for (const run of runs) {
		if (run.status === 'interrupted' || run.graders.length === 0) continue;
		attempts.push(run);
		for (const outcome of run.graders) {
			grades
				.getOrInsertComputed(outcome.id, () => ({
					settings: weightText(outcome),
					samples: new Map<number, GraderOutcome>(),
				}))
				.samples.set(run.attempt, outcome);
		}
	}

	return (
		<Show when={grades.size > 0}>
			<table class="attempt-grades mt-3 w-full text-xs tabular-nums @max-2xl/detail:block @2xl/detail:[&_tr]:h-9.5">
				<thead class="border-b text-left @max-2xl/detail:static @max-2xl/detail:block">
					<tr class="h-7 *:font-semibold @max-2xl/detail:flex @max-2xl/detail:justify-between">
						<th scope="col" class="pr-4">
							{conditionLabel(condition)} Graders
						</th>
						<th scope="colgroup" colspan={attempts.length} class="text-center">
							Scores by Attempt
						</th>
					</tr>
				</thead>
				<tbody class="@max-2xl/detail:block">
					<For each={grades.entries().toArray()}>
						{([grader, { samples, settings }]) => (
							<tr
								class={cn(
									FACET_ROW,
									'@max-2xl/detail:flex @max-2xl/detail:flex-wrap @max-2xl/detail:h-auto @max-2xl/detail:gap-x-1 @max-2xl/detail:gap-y-2 @max-2xl/detail:py-3',
								)}
							>
								<th
									scope="row"
									class="pr-4 text-left font-normal whitespace-nowrap @max-2xl/detail:whitespace-normal @max-2xl/detail:wrap-anywhere @max-2xl/detail:basis-full @max-2xl/detail:p-0 @max-2xl/detail:text-center"
								>
									<code title={settings}>{grader}</code>
								</th>
								<For each={attempts}>
									{run => (
										<td class="whitespace-nowrap @max-2xl/detail:flex-auto @max-2xl/detail:border-0! @max-2xl/detail:p-0! not-last:border-r not-last:border-border/60 not-last:pr-2 not-first-of-type:pl-2">
											<Show when={samples.get(run.attempt)} keyed>
												{outcome => (
													<span
														class="flex items-center gap-1.5 @max-2xl/detail:flex-col @max-2xl/detail:gap-0.75 @max-2xl/detail:[&_span]:gap-0.75 @max-2xl/detail:[&>span:last-child]:min-h-8 @max-2xl/detail:[&_button]:min-h-8"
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
						)}
					</For>
				</tbody>
			</table>
		</Show>
	);
}

/** Narrow panels align the labels and each Attempt on the same metric rows. */
const ATTEMPT_COLUMN = cn(
	'@max-2xl/detail:grid @max-2xl/detail:grid-rows-subgrid @max-2xl/detail:row-span-full @max-2xl/detail:h-auto @max-2xl/detail:border-0',
	'@max-2xl/detail:*:flex @max-2xl/detail:*:items-center @max-2xl/detail:*:min-h-8 @max-2xl/detail:*:border-b @max-2xl/detail:*:py-1 @max-2xl/detail:*:px-0.5',
);
function AttemptRow({ columns, id, run, declared, lead }: AttemptRowProps) {
	const finished = run.status === 'interrupted' ? null : run;
	const attempt = `${id}-${run.condition}-${run.attempt}`;
	return (
		<tr
			class={cn(
				FACET_ROW,
				ATTEMPT_COLUMN,
				'@max-2xl/detail:*:justify-center @max-2xl/detail:[&>th]:border-0 @max-2xl/detail:[&>th]:p-0 @max-2xl/detail:[&>th]:min-h-0',
			)}
		>
			{lead}
			<td
				class="pr-4"
				aria-label={`${conditionLabel(run.condition)} Attempt ${run.attempt}`}
				title={finished?.messages.map(({ directory }) => directory).join('\n')}
			>
				<span class="attempt-number flex items-center gap-2 @max-2xl/detail:flex-col @max-2xl/detail:gap-1">
					<span class="contents @max-2xl/detail:flex @max-2xl/detail:items-center @max-2xl/detail:gap-1.5">
						<RunCell run={run} />
						{run.attempt}
					</span>
					<Show when={finished} keyed>
						{run => (
							<span class="contents @max-2xl/detail:flex @max-2xl/detail:items-center @max-2xl/detail:gap-0.5 @max-xs/detail:text-[11px] @max-xs/detail:gap-px empty:hidden">
								<CachedIcon kind="session" reused={isReused(run)} />
								<StaleIcon run={run} />
								<PessimizedIcon sessions={run.messages} />
								<DisclosedIcon sessions={run.messages} />
							</span>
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
						declared={declared}
					/>
				)}
			</Show>
		</tr>
	);
}

function FinishedCells({ columns, attempt, run, declared }: FinishedCellsProps) {
	const { changes } = run;
	let files = '?';
	let filesTitle = 'Only the machine that ran this session knows its files.';
	if (typeof changes !== 'undefined') {
		files = `${changes.length}`;
		filesTitle = changes.map(({ status, path }) => `${status} \`${path}\``).join('\n');
	}

	let duration: string | undefined;
	let timeTitle: string | undefined;
	const durationMs = sessionTotal(run, 'durationMs');
	if (typeof durationMs === 'number') {
		const seconds = Math.round(durationMs / 1000);
		duration = formatDuration(seconds);
		timeTitle = formatSeconds(seconds);
	}

	let cost: string | undefined;
	let costTitle: string | undefined;
	const costUsd = sessionTotal(run, 'costUsd');
	if (typeof costUsd === 'number') {
		cost = formatDollars(costUsd);
		costTitle = judgeCostText(run);
	}

	return (
		<>
			<Show when={columns.has('triggers')}>
				<td class="pr-4 pl-3" data-label="Triggers">
					<AttemptTriggers id={attempt} run={run} declared={declared} />
				</td>
			</Show>
			<Show when={columns.has('files')}>
				<td data-label="Files" class="pr-4 text-right" title={filesTitle}>
					{files}
				</td>
			</Show>
			<Show when={columns.has('turns')}>
				<td data-label="Turns" class="pr-4 text-right">
					{sessionTotal(run, 'turns')}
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
	declared: { checked, expected },
}: {
	id: string;
	run: FinishedRun;
	declared: Declared;
}) {
	const message = ownMessage(run);
	// The message of the Case was never sent. It could fire nothing.
	if (typeof message === 'undefined') return null;

	const fired = new Set(
		message.triggers
			.values()
			.filter(({ kind }) => checked.includes(kind))
			.map(trigger => triggerName(trigger)),
	);
	const results = expected.map(trigger => {
		const name = triggerName(trigger);
		return { name, fired: Number(fired.delete(name)) };
	});
	if (results.length === 0 && fired.size === 0) return null;

	const extras = fired
		.values()
		.map(name => ({ name, fired: 1, unexpected: true as const }))
		.toArray();
	return (
		<span class="flex items-center gap-1 @max-2xl/detail:flex-col @max-2xl/detail:gap-0">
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
								class={cn(
									PILL_BUTTON,
									'min-h-7 @max-2xl/detail:min-h-6 @max-2xl/detail:w-full @max-2xl/detail:justify-center @max-2xl/detail:*:px-0.75 @max-2xl/detail:*:gap-0.5 @max-xs/detail:*:px-0.5 @max-xs/detail:*:gap-px',
								)}
								trigger={<TriggerSummary {...triggerTotals(1, group)} />}
							/>
							<TriggerPanel placement="beside" id={target} results={group} runs={1} />
						</>
					);
				}}
			</For>
		</span>
	);
}

/** What the votes of the judges on an attempt cost besides the attempt; empty unless each has a price. */
function judgeCostText({ messages }: FinishedRun) {
	const costs = messages.flatMap(({ judgeSessions }) =>
		judgeSessions.map(({ session }) => session.costUsd),
	);
	if (costs.length === 0) return '';

	const cost = knownTotal(costs);
	if (typeof cost === 'undefined') return '';

	const total = formatDollars(cost);
	return costs.length === 1
		? `Its judge vote cost ${total} more.`
		: `Its ${costs.length} judge votes cost ${total} more.`;
}

function GraderScore({ attempt, outcome }: { attempt: string; outcome: GraderOutcome }) {
	const { score, reused } = outcome;
	const unavailable = outcome.kind === 'check' && outcome.value === null;
	return (
		<span class="flex items-center gap-1.5">
			<Explained attempt={attempt} outcome={outcome}>
				<Show
					when={unavailable}
					fallback={
						<span class="flex items-center gap-1.5">
							<span class={cn('size-2.5 rounded-full', scoreFill(score))} />
							{formatRate(score)}
						</span>
					}
				>
					<span class="flex items-center gap-1.5 text-muted-foreground">
						<UnavailableMark />
						Unavailable
					</span>
				</Show>
			</Explained>
			<CachedIcon kind="grade" reused={reused} />
		</span>
	);
}

/** A sentence that gives the weight of a grader and whether it must pass. */
function weightText({ weight, zeroOnFailure }: GraderOutcome) {
	const note = `Weight ${weight}.`;
	return zeroOnFailure ? `${note} A failure zeros the Run Score.` : note;
}

/** A mark of a grader that did not pass opens its votes or its rationale; any other stays as it is. */
function Explained({ attempt, outcome, children }: ExplainedProps) {
	const { id, score } = outcome;
	const unavailable = outcome.kind === 'check' && outcome.value === null;
	const explained =
		unavailable ||
		(score < 1 && (outcome.kind === 'judge' || typeof outcome.rationale === 'string'));
	let details: JSX.Element;
	if (outcome.kind === 'judge') {
		details = <Votes votes={outcome.votes} />;
	} else if (outcome.value === null) {
		details = <p class="max-w-lg whitespace-pre-line wrap-anywhere">{outcome.rationale}</p>;
	} else {
		details = (
			<div class="max-w-lg">
				<ScoreRationale score={score} label={formatRate(score)} text={outcome.rationale} />
			</div>
		);
	}
	return (
		<Show when={explained} fallback={children}>
			<Popover
				id={`grader-${attempt}-${id}`}
				label={
					unavailable ? `Open why ${id} is unavailable.` : `Open the rationale of ${id}.`
				}
				class="underline decoration-muted-foreground decoration-dotted underline-offset-4"
				trigger={children}
			>
				{details}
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
	readonly declared: Declared;
}

interface ExplainedProps {
	/** The attempt of the grader, which makes the ID of the popover unique. */
	readonly attempt: string;
	readonly outcome: GraderOutcome;
	readonly children: JSX.Element;
}

interface AttemptRowProps {
	readonly columns: ReadonlySet<AttemptColumn>;
	readonly id: string;
	readonly run: RunRecord;
	/** The triggers that the run should fire; a baseline run fires none of the plugin. */
	readonly declared: Declared;
	/** The cell of the facet, which only its first row carries. */
	readonly lead: JSX.Element;
}
