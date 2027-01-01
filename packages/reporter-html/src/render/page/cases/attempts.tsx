import { formatDollars, formatDuration, formatSeconds } from '@ascendo/format';
import {
	creditOf,
	conditionLabel,
	triggerName,
	isReused,
	ownMessage,
	knownTotal,
	sessionTotal,
	type FinishedRun,
	type InterruptedRun,
	type RunRecord,
	type TriggerReading,
} from '@ascendo/reporter';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { GraderScore, Votes } from '@ascendo/ui/grader.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { PopoverPanel, PopoverButton, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { TriggerPanel, TriggerSummary, triggerTotals } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT, PILL_BUTTON } from '#render/page/ui/marks.ts';
import { Prose } from '#render/page/ui/prose.tsx';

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

			if (typeof run.changes !== 'undefined') columns.add('files');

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
			<table class="attempt-summary w-full whitespace-nowrap @2xl/cases:[&_tr>:last-child]:pr-0 text-[0.8125rem] @max-2xl/cases:block @max-2xl/cases:text-xs @2xl/cases:[&_tr]:h-9.5">
				<thead class="text-left text-xs @max-2xl/cases:sr-only">
					<tr class="h-7 border-b">
						<th class="w-full pr-4 font-semibold">Condition</th>
						{headings}
					</tr>
				</thead>
				<For each={facets}>
					{facet => (
						<tbody
							class={cn(
								'empty:hidden',
								'@max-2xl/cases:relative @max-2xl/cases:grid @max-2xl/cases:grid-flow-col @max-2xl/cases:grid-cols-[minmax(max-content,1fr)] @max-2xl/cases:auto-cols-max',
								'@max-2xl/cases:grid-rows-[repeat(7,auto)] @max-2xl/cases:pt-8 @max-2xl/cases:mb-3.5 @max-2xl/cases:overflow-x-auto',
								'@max-2xl/cases:[&_th[scope=rowgroup]]:absolute @max-2xl/cases:[&_th[scope=rowgroup]]:top-0 @max-2xl/cases:[&_th[scope=rowgroup]]:left-0',
								'@max-2xl/cases:[&:not(:has(td[data-label=Triggers]:not(:empty)))_[data-label=Triggers]]:hidden!',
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
										'attempt-labels hidden @max-2xl/cases:sticky @max-2xl/cases:left-0 @max-2xl/cases:order-first @max-2xl/cases:bg-popover @max-2xl/cases:text-muted-foreground',
										ATTEMPT_COLUMN,
										'@max-2xl/cases:*:justify-start @max-2xl/cases:*:font-normal @max-2xl/cases:*:pr-1.5 @max-xs/cases:*:pr-0.5',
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
			<table class="attempt-grades mt-3 w-full text-xs tabular-nums @max-2xl/cases:block @2xl/cases:[&_tr]:h-9.5">
				<thead class="border-b text-left @max-2xl/cases:static @max-2xl/cases:block">
					<tr class="h-7 *:font-semibold @max-2xl/cases:flex @max-2xl/cases:justify-between">
						<th scope="col" class="pr-4 @2xl/cases:w-full">
							{conditionLabel(condition)} Graders
						</th>
						<th scope="colgroup" colspan={attempts.length} class="text-center">
							Scores by Attempt
						</th>
					</tr>
				</thead>
				<tbody class="@max-2xl/cases:block">
					<For each={grades.entries().toArray()}>
						{([grader, { samples, settings }]) => (
							<tr
								class={cn(
									FACET_ROW,
									'@max-2xl/cases:flex @max-2xl/cases:flex-wrap @max-2xl/cases:justify-center @max-2xl/cases:h-auto @max-2xl/cases:gap-2 @max-2xl/cases:py-3',
								)}
							>
								<th
									scope="row"
									class="pr-4 text-left font-normal whitespace-nowrap @max-2xl/cases:whitespace-normal @max-2xl/cases:wrap-anywhere @max-2xl/cases:basis-full @max-2xl/cases:p-0 @max-2xl/cases:text-center"
								>
									<code title={settings}>{grader}</code>
								</th>
								<For each={attempts}>
									{run => (
										<td class="whitespace-nowrap @max-2xl/cases:border-0! @max-2xl/cases:p-0! not-last:border-r not-last:border-border/60 not-last:pr-2 not-first-of-type:pl-2">
											<Show when={samples.get(run.attempt)} keyed>
												{outcome => (
													<span
														class="flex items-center gap-1.5 @max-2xl/cases:flex-col @max-2xl/cases:gap-0.75 @max-2xl/cases:[&_span]:gap-0.75 @max-2xl/cases:[&>span:last-child]:min-h-8 @max-2xl/cases:[&_button]:min-h-8"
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
														<AttemptGrade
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
	'@max-2xl/cases:grid @max-2xl/cases:grid-rows-subgrid @max-2xl/cases:row-span-full @max-2xl/cases:h-auto @max-2xl/cases:border-0',
	'@max-2xl/cases:*:flex @max-2xl/cases:*:items-center @max-2xl/cases:*:min-h-8 @max-2xl/cases:*:border-b @max-2xl/cases:*:py-1 @max-2xl/cases:*:px-1.5 @max-md/cases:*:px-0.5',
);
function AttemptRow({ columns, id, run, declared, lead }: AttemptRowProps) {
	let finished: FinishedRun | undefined;
	let prerequisite: InterruptedRun['prerequisite'];
	if (run.status === 'interrupted') {
		({ prerequisite } = run);
	} else {
		finished = run;
	}

	const attempt = `${id}-${run.condition}-${run.attempt}`;
	return (
		<tr
			class={cn(
				FACET_ROW,
				ATTEMPT_COLUMN,
				'@max-2xl/cases:min-w-12 @max-2xl/cases:*:justify-center @max-2xl/cases:[&>th]:border-0 @max-2xl/cases:[&>th]:p-0 @max-2xl/cases:[&>th]:min-h-0',
			)}
		>
			{lead}
			<td
				class="pr-4"
				aria-label={`${conditionLabel(run.condition)} Attempt ${run.attempt}`}
				title={finished?.messages.map(({ directory }) => directory).join('\n')}
			>
				<span class="attempt-number flex items-center gap-2 @max-2xl/cases:flex-col @max-2xl/cases:gap-1">
					<span class="contents @max-2xl/cases:flex @max-2xl/cases:items-center @max-2xl/cases:gap-1.5">
						<RunCell run={run} />
						{run.attempt}
					</span>
					<Show when={finished} keyed>
						{run => (
							<span class="contents @max-2xl/cases:flex @max-2xl/cases:items-center @max-2xl/cases:gap-0.5 @max-xs/cases:text-[11px] @max-xs/cases:gap-px empty:hidden">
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
				<Show when={prerequisite} keyed fallback={<Outcome run={run} />}>
					{({ id }) => (
						<PopoverButton
							id={`prerequisite-${id}`}
							label={`Why ${conditionLabel(run.condition)} Attempt ${run.attempt} has no score`}
							class={cn(PILL_BUTTON, 'ml-auto')}
							trigger={<Outcome run={run} />}
						/>
					)}
				</Show>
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

/** Siblings stopped by the same Session share one panel. */
export function PrerequisitePanels({ runs }: { runs: readonly RunRecord[] }) {
	const origins = new Map<string, NonNullable<InterruptedRun['prerequisite']>>();
	for (const run of runs) {
		if (run.status === 'interrupted' && run.reason === 'prerequisite') {
			origins.set(run.prerequisite.id, run.prerequisite);
		}
	}
	return (
		<For each={origins.values().toArray()}>
			{cause => (
				<PopoverPanel id={`prerequisite-${cause.id}`}>
					<PrerequisiteDetails cause={cause} />
				</PopoverPanel>
			)}
		</For>
	);
}
function PrerequisiteDetails({
	cause: { case: owner, checks },
}: {
	cause: NonNullable<InterruptedRun['prerequisite']>;
}) {
	return (
		<>
			<div class={POPOVER_TITLE}>Unavailable Blocking Grader Evidence</div>
			<p class="mb-2 text-xs">
				The Run ended without a score after <code class="wrap-anywhere">{owner}</code>.
			</p>
			<ul class="max-w-lg divide-y text-xs">
				<For each={checks.filter(grade => creditOf(grade) === null)}>
					{check => (
						<li class="py-2">
							<code class="font-semibold wrap-anywhere">{check.id}</code>
							{check.kind === 'judge' ? (
								<Votes votes={check.votes} />
							) : (
								<Show when={check.rationale} keyed>
									{text => (
										<p class="whitespace-pre-line wrap-anywhere">
											<Prose text={text} />
										</p>
									)}
								</Show>
							)}
						</li>
					)}
				</For>
			</ul>
		</>
	);
}

function FinishedCells({ columns, attempt, run, declared }: FinishedCellsProps) {
	const { changes } = run;
	const filesTitle = changes?.map(({ status, path }) => `${status} \`${path}\``).join('\n');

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
					{changes?.length}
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
		<span class="flex items-center gap-1 @max-2xl/cases:flex-col @max-2xl/cases:gap-0">
			<For each={[results, extras]}>
				{group => {
					if (group.length === 0) return null;

					const kind = group === results ? 'Expected' : 'Unexpected';
					const target = `attempt-triggers-${kind}-${id}`;
					const totals = triggerTotals(1, group);
					return (
						<>
							<PopoverButton
								id={target}
								label={`${kind} Triggers for ${conditionLabel(run.condition)} Attempt ${run.attempt}`}
								class={cn(
									PILL_BUTTON,
									'min-h-7 @max-2xl/cases:min-h-6 @max-2xl/cases:w-full @max-2xl/cases:justify-center @max-2xl/cases:*:px-0.75 @max-2xl/cases:*:gap-0.5 @max-xs/cases:*:px-0.5 @max-xs/cases:*:gap-px',
								)}
								trigger={<TriggerSummary {...totals} />}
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

function AttemptGrade({ attempt, outcome }: { attempt: string; outcome: GraderOutcome }) {
	const grade = {
		...outcome,
		attempt,
		grader: outcome.id,
		score: creditOf(outcome),
	};
	return (
		<span class="flex items-center gap-1.5">
			<CachedIcon kind="grade" reused={outcome.reused} />
			<GraderScore {...grade} />
		</span>
	);
}

/** A sentence that gives the weight of a grader and whether it must pass. */
function weightText({ weight, zeroOnFailure }: GraderOutcome) {
	const note = `Weight ${weight}.`;
	return zeroOnFailure ? `${note} A failure zeros the Run score.` : note;
}

type AttemptColumn = 'files' | 'triggers' | 'turns' | 'time' | 'cost';

interface FinishedCellsProps {
	readonly columns: ReadonlySet<AttemptColumn>;
	/** Makes the IDs of the popovers of the attempt unique. */
	readonly attempt: string;
	readonly run: FinishedRun;
	readonly declared: Declared;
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
