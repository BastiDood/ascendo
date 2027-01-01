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

	return (
		<div class="flex min-w-max flex-col gap-3 text-xs whitespace-nowrap *:w-full [&_thead_th]:font-semibold [&_tr]:h-9.5">
			<table class="attempt-summary text-right text-[0.8125rem] [&_tr>:not(:last-child)]:pr-4 [&_[data-label=Triggers]]:text-left [&_[data-label=Triggers]]:pl-3">
				<thead class="text-xs">
					<tr class="h-7 border-b">
						<th class="w-full text-left">Condition</th>
						<th class="text-left">Attempt</th>
						<th>Score</th>
						<Show when={columns.has('triggers')}>
							<th data-label="Triggers">Triggers</th>
						</Show>
						<Show when={columns.has('files')}>
							<th>Files</th>
						</Show>
						<Show when={columns.has('turns')}>
							<th>Turns</th>
						</Show>
						<Show when={columns.has('time')}>
							<th>Time</th>
						</Show>
						<Show when={columns.has('cost')}>
							<th>Cost</th>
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
			<table class="attempt-grades tabular-nums [&_th:first-child]:pr-4">
				<thead class="border-b text-left">
					<tr class="h-7">
						<th scope="col" class="w-full">
							{conditionLabel(condition)} Graders
						</th>
						<th scope="colgroup" colspan={attempts.length} class="text-center">
							Scores by Attempt
						</th>
					</tr>
				</thead>
				<tbody class="[&_td:not(:last-child)]:border-r [&_td:not(:last-child)]:border-border/60 [&_td:not(:last-child)]:pr-2 [&_td+td]:pl-2">
					<For each={grades.entries().toArray()}>
						{([grader, { samples, settings }]) => (
							<tr class={FACET_ROW}>
								<th scope="row" class="text-left font-normal">
									<code title={settings}>{grader}</code>
								</th>
								<For each={attempts}>
									{run => (
										<td>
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
		<tr class={FACET_ROW}>
			{lead}
			<td
				class="text-left"
				aria-label={`${conditionLabel(run.condition)} Attempt ${run.attempt}`}
				title={finished?.messages.map(({ directory }) => directory).join('\n')}
			>
				<span class="attempt-number flex items-center gap-2 *:shrink-0">
					<RunCell run={run} />
					{run.attempt}
					<Show when={finished} keyed>
						{run => (
							<>
								<CachedIcon kind="session" reused={isReused(run)} />
								<StaleIcon run={run} />
								<PessimizedIcon sessions={run.messages} />
								<DisclosedIcon sessions={run.messages} />
							</>
						)}
					</Show>
				</span>
			</td>
			<td class="*:align-middle [&>button]:ml-auto">
				<Show when={prerequisite} keyed fallback={<Outcome run={run} />}>
					{({ id }) => (
						<PopoverButton
							id={`prerequisite-${id}`}
							label={`Why ${conditionLabel(run.condition)} Attempt ${run.attempt} has no score`}
							class={PILL_BUTTON}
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
				<PopoverPanel id={`prerequisite-${cause.id}`} class="text-xs [&>p]:mb-2">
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
			<p>
				The Run ended without a score after <code class="whitespace-nowrap">{owner}</code>.
			</p>
			<ul class="max-w-lg divide-y *:py-2">
				<For each={checks.filter(grade => creditOf(grade) === null)}>
					{check => (
						<li>
							<code class="font-semibold whitespace-nowrap">{check.id}</code>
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
				<td data-label="Triggers">
					<AttemptTriggers id={attempt} run={run} declared={declared} />
				</td>
			</Show>
			<Show when={columns.has('files')}>
				<td title={filesTitle}>{changes?.length}</td>
			</Show>
			<Show when={columns.has('turns')}>
				<td>{sessionTotal(run, 'turns')}</td>
			</Show>
			<Show when={columns.has('time')}>
				<td title={timeTitle}>{duration}</td>
			</Show>
			<Show when={columns.has('cost')}>
				<td title={costTitle}>{cost}</td>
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
		<span class="flex items-center gap-1">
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
								class={cn(PILL_BUTTON, 'min-h-7')}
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
