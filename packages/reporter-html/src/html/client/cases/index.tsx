import {
	conditionLabel,
	graderComparisons,
	passDrops,
	pluginReadings,
	roleTitle,
	ROLES,
	type GraderComparison,
	type PluginReading,
	type Report,
	type RunRecord,
} from '@ascendo/core';
import { formatDollarChange, formatDollars, formatRate } from '@ascendo/format';
import { changeBadge, DOT_REFERENCE, DOT_SUBJECT } from '@ascendo/ui/charts.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover, PopoverButton, PopoverPanel } from '@ascendo/ui/popover.tsx';
import { RoleReliability, type Reliability } from '@ascendo/ui/role-reliability.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, SCORE_SCALE } from '@ascendo/ui/score.tsx';
import { ShiftPlot } from '@ascendo/ui/shift-plot.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { TriggerBadge, TriggerSummary, triggerTotals } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { COMPARED } from '#html/client/ui/labels.ts';
import {
	PILL_BUTTON,
	CRITICAL,
	UNRESOLVED,
	OUTCOME_ERRORED_ICON,
	OUTCOME_ERRORED_TEXT,
	OUTCOME_INTERRUPTED_ICON,
	OUTCOME_INTERRUPTED_TEXT,
} from '#html/client/ui/marks.ts';

import { Attempts } from './attempts.tsx';
import {
	TriggerDetails,
	PassWarning,
	Diagnostic,
	diagnosticsOf,
	type Finding,
	diagnostic,
	UNEXPECTED,
} from './diagnostics.tsx';
import { GraderDots, GraderTable, Metric } from './graders.tsx';
import {
	CachedIcon,
	CELL_INTERRUPTED,
	CELL_ERRORED,
	SATURATED_LABEL,
	FlagIcon,
	GenerationBadge,
	GenerationIcon,
	DISCLOSED,
	PESSIMIZED,
	RunCell,
	STALE_ICON,
	STALE_LABEL,
} from './marks.tsx';
import { passSample, scoreSample } from './metrics.ts';
import { AllPassPreview, curvesOf, kAxisOf, shortfallOf, type Shortfall } from './reliability.tsx';
import { rowsOf, type CaseRow } from './runs.ts';
import { shiftsOf } from './shift.ts';

const LEGEND = 'legend-cases';

const DIAGNOSTICS =
	'case-diagnostics col-start-1 flex min-h-5 max-w-36 flex-wrap items-center gap-1 pe-2 @max-[52rem]:max-w-26';
const SCORE = '@min-[52rem]:col-start-3 @min-[52rem]:ms-3 @6xl:ms-6';
const COST = '@min-[52rem]:col-span-4 @min-[52rem]:col-start-4 @min-[52rem]:ms-3 @6xl:ms-6';
const PASSED = 'col-span-3 col-start-9 row-start-1 ms-2 @6xl:ms-6';
const RUNS = '@min-[68rem]:col-start-8 @min-[68rem]:ms-6';
const GRADERS = '@min-[68rem]:col-start-12 @min-[68rem]:ms-6';
const TRIGGERS = '@min-[68rem]:col-start-13 @min-[68rem]:ms-6';
const CACHE = '@min-[68rem]:col-start-14 @min-[68rem]:ms-6';
const MOBILE_METRIC =
	'@max-[52rem]:col-span-full @max-[52rem]:flex @max-[52rem]:flex-wrap @max-[52rem]:items-center @max-[52rem]:justify-between @max-[52rem]:gap-1 @max-[52rem]:has-[>:only-child]:hidden';
const LABEL = 'hidden text-[11px] text-muted-foreground @max-[52rem]:block';
const COST_VALUES =
	'contents @max-[52rem]:grid @max-[52rem]:min-w-36 @max-[52rem]:grid-cols-[minmax(4.5ch,max-content)_0.875em_minmax(4.5ch,max-content)_1fr] @max-[52rem]:items-baseline @max-[52rem]:gap-x-0.75';

/**
 * Every case of the report, grouped by role, one line each. A role opens into its reliability and
 * the shift of each of its cases, then its cases. Each summary opens a popover. The
 * header and every line are subgrids of one grid. Corresponding columns stay aligned across Roles.
 */
export function CaseList({ report }: { report: Report }) {
	const rows = rowsOf(report);
	const dropsByCase = Map.groupBy(passDrops(report), ({ id }) => id);

	const lines = rows
		.map(row => {
			const { summary } = row;
			const drops = dropsByCase.get(summary.id);
			const readings = pluginReadings(summary, report.pin);
			const findings = diagnosticsOf(summary, readings, drops);
			const severity = findings[0]?.severity ?? Number.POSITIVE_INFINITY;

			const triggerRows = readings.filter(
				({ runs, triggers }) => runs > 0 && triggers.length > 0,
			);
			const graders = graderComparisons(summary, report.pin);

			return { row, triggerRows, graders, findings, severity };
		})
		.toArray();

	const columns = new Set<CaseColumn>();
	for (const {
		row: { summary, costs, runs, baseline },
		findings,
		graders,
		triggerRows,
	} of lines) {
		if (findings.length > 0) columns.add('diagnostics');
		if (summary.plugin.summary.runs > 0 || summary.baseline.summary.runs > 0) {
			columns.add('measured');
		}
		if (costs.from !== null || costs.to !== null) columns.add('cost');
		if (runs.length + baseline.runs.length > 0) columns.add('runs');
		if (graders.length > 0) columns.add('graders');
		if (triggerRows.length > 0) columns.add('triggers');
		if (typeof summary.generations.plugin !== 'undefined') columns.add('cache');
	}

	const byRole = Map.groupBy(lines, ({ row }) => row.summary.role);
	const curves = curvesOf(report);

	return (
		<div class="@container overflow-x-auto text-xs">
			<div class="case-grid grid min-w-0 grid-cols-[max-content_minmax(0,1fr)_repeat(12,max-content)]">
				{ROLES.map(role => {
					const members = byRole.get(role);
					if (typeof members === 'undefined') return null;

					const roleCurves = curves.get(role) ?? [];
					const k = kAxisOf(roleCurves);
					const shortfall = shortfallOf(report, role, roleCurves);
					const shifts = shiftsOf(members.values().map(({ row }) => row));

					const ordered = members.sort((a, b) => {
						if (a.severity !== b.severity) return a.severity - b.severity;

						const first = a.row.summary.id;
						const second = b.row.summary.id;
						if (first === second) return 0;
						return first < second ? -1 : 1;
					});

					return (
						<details
							open
							class="group/role col-span-full grid grid-cols-subgrid details-content:col-span-full details-content:grid details-content:grid-cols-subgrid"
						>
							<summary class="col-span-full flex min-h-8 cursor-pointer list-none flex-wrap items-center gap-2 border-b bg-muted/40 px-2 text-xs text-muted-foreground select-none hover:bg-muted/60">
								<span class="flex w-4">
									<span class="icon-[lucide--chevron-right] group-open/role:hidden" />
									<span class="hidden icon-[lucide--chevron-down] group-open/role:inline-block" />
								</span>
								<span class="font-semibold text-foreground">
									<RoleLabel role={role}>{roleTitle(role)}</RoleLabel>
								</span>
								<span class={TONE_NEUTRAL}>
									{members.length} {members.length === 1 ? 'Case' : 'Cases'}
								</span>
								<span class="ml-auto empty:hidden">
									<AllPassPreview curves={roleCurves} />
								</span>
							</summary>
							<Show when={k !== null || shifts.length > 0}>
								<RolePanel
									curves={roleCurves}
									k={k}
									shortfall={shortfall}
									shifts={shifts}
								/>
							</Show>
							<ColumnHeader columns={columns} />
							{ordered.map(({ row, triggerRows, graders, findings }) => (
								<CaseLine
									row={row}
									report={report}
									columns={columns}
									triggerRows={triggerRows}
									graders={graders}
									findings={findings}
								/>
							))}
						</details>
					);
				})}
			</div>
		</div>
	);
}

/** What a role shows before its cases: how reliably it passes and how each case shifted. */
function RolePanel({ curves, k, shortfall, shifts }: RolePanelProps) {
	return (
		<div class="col-span-full overflow-clip border-b">
			{/* The list scrolls sideways. The panel therefore takes the width of the scroll container, which a container query gives. It also stays in view. */}
			<div class="sticky left-0 flex w-[100cqw] flex-col items-center gap-2 px-3 py-3">
				<Show when={curves.length > 1}>
					<span class="flex items-center gap-3 text-xs text-muted-foreground">
						<ConditionKey />
						<Show when={shortfall} keyed>
							{shortfall => <ErroredKey shortfall={shortfall} />}
						</Show>
					</span>
				</Show>
				{/* Each panel takes between 18 and 26 rem, as many fit in a row as the width allows, and every row centers, a wrapped one too. */}
				<div class="flex w-full flex-wrap justify-center gap-x-6 gap-y-3 *:max-w-104 *:flex-[1_1_18rem]">
					<Show when={k} keyed>
						{k => <RoleReliability curves={curves} x={k} />}
					</Show>
					<Show when={shifts.length > 0}>
						<ShiftPlot shifts={shifts} />
					</Show>
				</div>
			</div>
		</div>
	);
}

/** What the two dots of the conditions mean. It sits in the key of a chart that shows both conditions. */
function ConditionKey() {
	return (
		<>
			<span class="flex items-center gap-1.5">
				<span class={DOT_REFERENCE} />
				{conditionLabel('baseline')}
			</span>
			<span class="flex items-center gap-1.5">
				<span class={DOT_SUBJECT} />
				{conditionLabel('plugin')}
			</span>
		</>
	);
}
/** The errored runs that end the reliability curves of a role before its planned runs. */
function ErroredKey({ shortfall: { errored, depth, planned } }: { shortfall: Shortfall }) {
	let subject: string;
	let label: string;
	if (errored === 1) {
		subject = 'A run';
		label = 'Error';
	} else {
		subject = `${errored} runs`;
		label = 'Errors';
	}

	return (
		<span
			class="flex items-center gap-1.5"
			title={`${subject} errored. \`pass^k\` therefore ends at \`k = ${depth}\` of ${planned} planned runs. The next \`asc run full\` runs them again.`}
		>
			<span class={cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT)} />
			{errored} {label}
		</span>
	);
}

/** All Roles share one set of columns to keep their Case rows aligned. */
type CaseColumn = 'diagnostics' | 'cost' | 'runs' | 'measured' | 'graders' | 'triggers' | 'cache';
type CaseColumns = ReadonlySet<CaseColumn>;

function ColumnHeader({ columns }: { columns: CaseColumns }) {
	return (
		<div class="case-head @max-[68rem]:hidden col-span-full grid h-7 grid-cols-subgrid items-center border-b px-2 text-xs whitespace-nowrap text-muted-foreground">
			<Show when={columns.has('diagnostics')}>
				<span class={DIAGNOSTICS}>Diagnostics</span>
			</Show>
			<span class="col-start-2">Case</span>
			<Show when={columns.has('measured')}>
				<span class={SCORE}>{COMPARED}</span>
			</Show>
			<Show when={columns.has('cost')}>
				<span class={COST} title="Mean cost per completed Attempt">
					Cost
				</span>
			</Show>
			<Show when={columns.has('runs')}>
				<span class={RUNS}>Runs</span>
			</Show>
			<Show when={columns.has('measured')}>
				<span title="Completed Runs with full credit" class={cn(PASSED, 'text-right')}>
					Passed
				</span>
			</Show>
			<Show when={columns.has('graders')}>
				<span class={GRADERS} title="Mean Score of each Grader with the Plugin">
					Graders
				</span>
			</Show>
			<Show when={columns.has('triggers')}>
				<span class={TRIGGERS}>Triggers</span>
			</Show>
			<Show when={columns.has('cache')}>
				<span class={CACHE} title="Plugin Attempt reuse">
					Cache
				</span>
			</Show>
		</div>
	);
}

function CaseLine({ row, report, columns, graders, triggerRows, findings }: CaseLineProps) {
	const { summary, baseline, runs } = row;
	const { plugin, flags } = summary;
	const current = plugin.summary;
	const reference = baseline.result.summary;
	const { interval } = current;

	const name = `case-${summary.id}`;
	const severity = findings[0]?.severity;

	return (
		<section
			id={name}
			class="case-line @max-[68rem]:gap-y-1 col-span-full grid min-h-9 grid-cols-subgrid items-center border-b px-2 py-1 text-xs whitespace-nowrap target:bg-muted/50"
		>
			<Show when={columns.has('diagnostics')}>
				<div class={DIAGNOSTICS}>
					{findings.map(finding => (
						<Diagnostic id={summary.id} finding={finding} />
					))}
				</div>
			</Show>
			<span class="case-name col-start-2 row-start-1 whitespace-normal wrap-anywhere flex items-center gap-2">
				<code class={diagnostic.caseId({ severity })}>{summary.id}</code>
				{flags.map(flag => (
					<FlagIcon flag={flag} />
				))}
			</span>
			<Show when={columns.has('measured')}>
				<div class={cn('case-score', SCORE, MOBILE_METRIC)}>
					<span class={LABEL}>{COMPARED}</span>
					<Metric
						track
						from={scoreSample(reference.mean)}
						to={scoreSample(current.mean)}
					/>
				</div>
			</Show>
			<Show when={columns.has('cost')}>
				<div
					class={cn(
						'case-cost grid grid-cols-subgrid items-center gap-x-0.75',
						COST,
						MOBILE_METRIC,
					)}
				>
					<span class={LABEL}>Cost</span>
					<CostShift {...row.costs} />
				</div>
			</Show>
			<Show when={columns.has('measured')}>
				<span
					class={cn(
						'case-passed grid grid-cols-subgrid items-center gap-x-0.75 @max-[38rem]:text-[11px]',
						PASSED,
					)}
					title={
						typeof interval === 'undefined'
							? ''
							: `The pass rate of the Plugin lies between ${formatRate(interval.lower)} and ${formatRate(interval.upper)} with ${formatRate(report.confidence)} confidence.`
					}
				>
					<Metric from={passSample(reference)} to={passSample(current)} />
				</span>
			</Show>
			<Show
				when={
					columns.has('runs') ||
					columns.has('graders') ||
					columns.has('triggers') ||
					columns.has('cache')
				}
			>
				<div class="case-facets contents @max-[68rem]:col-span-full @max-[68rem]:grid @max-[68rem]:grid-flow-col @max-[68rem]:auto-cols-fr @max-[68rem]:items-center @max-[68rem]:gap-2">
					<Show when={columns.has('runs')}>
						<Facet
							name={name}
							title="Attempts"
							available={runs.length + baseline.runs.length > 0}
							preview={
								<span class="flex flex-col gap-0.5">
									<RunStrip runs={baseline.runs} />
									<RunStrip runs={runs} />
								</span>
							}
						>
							<Attempts id={summary.id} row={row} graders={graders} />
						</Facet>
					</Show>
					<Show when={columns.has('graders')}>
						<Facet
							name={name}
							title="Graders"
							available={graders.length > 0}
							preview={<GraderDots graders={graders} />}
						>
							<GraderTable id={name} graders={graders} />
						</Facet>
					</Show>
					<Show when={columns.has('triggers')}>
						<div
							class={cn(
								TRIGGERS,
								'case-triggers flex flex-wrap items-center gap-1 @min-[52rem]:max-w-36 @max-[52rem]:justify-center',
							)}
						>
							{[false, true].map(unexpected => {
								const rows = triggerRows
									.map(({ source, runs, triggers }) => ({
										source,
										runs,
										triggers: triggers.filter(
											trigger => trigger.unexpected === unexpected,
										),
									}))
									.filter(({ triggers }) => triggers.length > 0);
								const [first] = rows;
								if (typeof first === 'undefined') return null;
								const label = unexpected
									? 'Unexpected Triggers'
									: 'Expected Triggers';
								return (
									<Popover
										id={`${label}-${name}`}
										label={label}
										class={cn(PILL_BUTTON, 'min-h-7 gap-1')}
										trigger={
											<>
												<Show when={first.source === 'Pin'}>Pin</Show>
												<TriggerSummary
													{...triggerTotals(first.triggers, first.runs)}
												/>
											</>
										}
									>
										<TriggerDetails rows={rows} caseId={summary.id} />
									</Popover>
								);
							})}
						</div>
					</Show>
					<Show when={columns.has('cache')}>
						<span class={cn(CACHE, 'case-cache flex justify-center')}>
							<GenerationIcon
								condition="plugin"
								generation={summary.generations.plugin}
							/>
						</span>
					</Show>
				</div>
			</Show>
		</section>
	);
}

interface FacetProps {
	readonly name: string;
	readonly title: string;
	readonly available: boolean;
	readonly preview: JSX.Element;
	readonly children: JSX.Element;
}

/** Keep the Case and its neighbors in place while the User inspects the evidence. */
function Facet({ name, title, available, preview, children }: FacetProps) {
	const slot = title === 'Attempts' ? RUNS : GRADERS;
	return (
		<Show when={available} fallback={<span class={slot} />}>
			<Popover
				id={`${title}-${name}`}
				label={title}
				class={cn(
					slot,
					'case-facet flex min-h-7 w-fit max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 hover:bg-muted @max-[52rem]:w-full @max-[52rem]:flex-wrap @max-[52rem]:justify-center @max-[38rem]:self-stretch',
				)}
				trigger={
					<>
						<span class="hidden text-[11px] text-muted-foreground @min-[38rem]:@max-[68rem]:block">
							{title}
						</span>
						<span class="flex max-w-full flex-wrap items-center justify-center gap-1 *:max-w-full">
							{preview}
						</span>
					</>
				}
			>
				{children}
			</Popover>
		</Show>
	);
}

/** The mean cost of an attempt: the baseline, then the plugin, and then the change. */
function CostShift({ from, to }: { from: number | null; to: number | null }) {
	if (from !== null && to !== null) {
		const delta = to - from;
		return (
			<span class={COST_VALUES}>
				<span class="justify-self-end text-muted-foreground">{formatDollars(from)}</span>
				<span class="justify-self-center text-muted-foreground">{'\u2192'}</span>
				<span class="justify-self-start">{formatDollars(to)}</span>
				<span class={changeBadge(-delta)}>{formatDollarChange(delta)}</span>
			</span>
		);
	}
	let title: string;
	let alignment: string;
	let value: number;
	if (from === null) {
		if (to === null) return null;
		title = 'Plugin';
		alignment = 'col-start-3 justify-self-start';
		value = to;
	} else {
		title = 'Baseline';
		alignment = 'justify-self-end';
		value = from;
	}

	return (
		<span class={cn(COST_VALUES, 'text-muted-foreground')} title={title}>
			<span class={alignment}>{formatDollars(value)}</span>
		</span>
	);
}

/** One cell for each attempt of a condition, colored by its score. */
function RunStrip({ runs }: { runs: readonly RunRecord[] }) {
	return (
		<span class="flex min-h-2.5 max-w-42 flex-wrap gap-0.5">
			{runs.map(run => (
				<RunCell run={run} />
			))}
		</span>
	);
}

interface CaseLineProps {
	readonly row: CaseRow;
	readonly report: Report;
	readonly columns: CaseColumns;
	readonly graders: readonly GraderComparison[];
	readonly triggerRows: readonly PluginReading[];
	readonly findings: readonly Finding[];
}

interface RolePanelProps {
	/** The curves of the conditions of the role; empty without two attempts in every case. */
	readonly curves: readonly Reliability[];
	/** The axis of k of the role; null without curves. */
	readonly k: ReturnType<typeof kAxisOf>;
	/** The errored runs that end the curves before the planned runs; absent when nothing ends them early. */
	readonly shortfall: Shortfall | undefined;
	readonly shifts: ReturnType<typeof shiftsOf>;
}

/** The colors of the score cells, then the trigger of the legend of every mark of the list. */
export function CaseLegend() {
	return (
		<span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
			{SCORE_SCALE.map(({ label, fill }) => (
				<span class="flex items-center gap-1.5">
					<span class={cn('size-2.5 rounded-xs', fill)} />
					{label}
				</span>
			))}
			<PopoverButton
				id={LEGEND}
				label="Open the legend of the cases."
				class="flex h-6 items-center gap-1.5 rounded-md border px-2 text-foreground hover:bg-muted"
				trigger={
					<>
						<span class="icon-[lucide--info]" />
						Legend
					</>
				}
			/>
		</span>
	);
}

/** The panel of the legend, which sits outside the summary line of its section. */
export function CaseLegendPanel({ confidence }: { confidence: number }) {
	return (
		<PopoverPanel id={LEGEND}>
			<CaseKey confidence={confidence} />
		</PopoverPanel>
	);
}

/** What every mark of the case list means. */
function CaseKey({ confidence }: { confidence: number }) {
	return (
		<dl class="grid grid-cols-[5.5rem_max-content_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
			<dt class="font-medium">Runs</dt>
			<dd class={KEY_LIST}>
				<p class="col-span-2">
					Each cell matches the mark beside its attempt in the color of its score.
				</p>
				<p class="col-span-2">
					The upper strip shows Baseline Attempts. The lower strip shows Plugin Attempts.
					Select either strip for scores by Attempt and Grader.
				</p>
				<KeyMark mark={<Cell fill={CELL_INTERRUPTED} />}>
					A stop cut the attempt off.
				</KeyMark>
				<KeyMark mark={<Cell fill={CELL_ERRORED} />}>The session errored.</KeyMark>
			</dd>
			<dt class="font-medium">Score</dt>
			<dd class={KEY_LIST}>
				<KeyMark
					mark={<span class={cn(OUTCOME_INTERRUPTED_ICON, OUTCOME_INTERRUPTED_TEXT)} />}
				>
					A stop cut the attempt off.
				</KeyMark>
				<KeyMark mark={<span class={cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT)} />}>
					The session errored.
				</KeyMark>
			</dd>
			<dt class="font-medium">Means</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<span class={DOT_REFERENCE} />}>The mean of the baseline.</KeyMark>
				<KeyMark mark={<span class={DOT_SUBJECT} />}>The mean of the plugin.</KeyMark>
				<p class="col-span-2">
					The line between them is green for a gain and red for a loss. Hover over a gray
					value to see its source. A plain gray 0 stands for 0% to 100%.
				</p>
			</dd>
			<dt class="font-medium">Cost</dt>
			<dd class={KEY_TEXT}>
				Mean cost compares Baseline to Plugin. The change is green when the plugin costs
				less and red when it costs more.
			</dd>
			<dt class="font-medium">Passed</dt>
			<dd class={KEY_TEXT}>
				{`The completed attempts that scored 100%, out of all completed attempts: the baseline, then the plugin. A hover shows the ${formatRate(confidence)} interval of the pass rate of the plugin.`}
			</dd>
			<dt class="font-medium">Diagnostics</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<Icon class={CRITICAL} label="Failure Limit Exceeded" />}>
					<strong>Failure Limit Exceeded.</strong> A Grader exceeded its allowed failure
					rate across Plugin Runs.
				</KeyMark>
				<KeyMark mark={<Icon class={UNRESOLVED} label="Unresolved Evidence" />}>
					<strong>Unresolved Evidence.</strong> No Plugin Run completed or an errored
					Plugin Run left a failure limit unresolved.
				</KeyMark>
				<KeyMark mark={<PassWarning lostMajority />}>
					<strong>Lost Majority.</strong> The reference passed more than half of its
					completed Runs. The Plugin passed half or fewer.
				</KeyMark>
				<KeyMark mark={<PassWarning lostMajority={false} />}>
					<strong>Pass Rate Drop.</strong> The Plugin passed a smaller share of completed
					Runs.
				</KeyMark>
				<KeyMark mark={<Icon class={UNEXPECTED} label="Unexpected Trigger" />}>
					<strong>Unexpected Trigger.</strong> A Plugin Run fired a Trigger the Case did
					not expect.
				</KeyMark>
				<p class="col-span-2">
					Red fractions show errored Runs over finished Runs. An unlabeled fraction refers
					to the current Plugin. Pin means the matched Plugin Condition in the pinned
					report. Select any other diagnostic for its evidence. Pass rate warnings
					describe observed rates.
				</p>
			</dd>
			<dt class="font-medium">Graders</dt>
			<dd class={KEY_TEXT}>
				Dots show the Plugin mean score of each Grader. An outline means no Plugin Runs
				completed. Each row shows Mean Score and Pass Rate. Only full credit counts as a
				pass. Plugin Effect shows the Plugin value minus the Baseline value. Change since
				Pin compares Baseline, Plugin, and Plugin Effect from the Pin to this Run.
			</dd>
			<dt class="font-medium">Triggers</dt>
			<dd class={KEY_LIST}>
				<p class="col-span-2">
					The fraction counts expected firings across all runs. Unexpected firings appear
					separately. Select either count for its Triggers.
				</p>
				<KeyMark mark={<TriggerBadge state="fired">5/5</TriggerBadge>}>
					All expected triggers fired.
				</KeyMark>
				<KeyMark mark={<TriggerBadge state="partial">3/5</TriggerBadge>}>
					Some expected firings were missed.
				</KeyMark>
				<KeyMark mark={<TriggerBadge state="silent" />}>
					Expected in the run but did not fire.
				</KeyMark>
				<KeyMark mark={<TriggerBadge state="unexpected" />}>
					Fired without being expected.
				</KeyMark>
				<p class="col-span-2">
					Open Triggers for mean scores when each Trigger fired or was skipped. Errors are
					counted out of all finished Plugin Runs. Trigger fractions count completed
					Plugin Runs.
				</p>
			</dd>
			<dt class="font-medium">Flags</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<FlagIcon flag="SATURATED" />}>{SATURATED_LABEL}</KeyMark>
			</dd>
			<dt class="font-medium">Cache</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<GenerationBadge reused label="Reused" />}>
					The condition reused its stored attempts.
				</KeyMark>
				<KeyMark mark={<GenerationBadge reused={false} label="Rerun" />}>
					The condition ran its attempts again. A hover says why.
				</KeyMark>
			</dd>
			<dt class="font-medium">Cached</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<CachedIcon kind="session" reused />}>
					The session came from an earlier invocation.
				</KeyMark>
				<KeyMark mark={<CachedIcon kind="grade" reused />}>
					The grade came from an earlier invocation.
				</KeyMark>
				<KeyMark mark={<span class={cn(STALE_ICON, 'text-caution')} />}>
					{STALE_LABEL}
				</KeyMark>
				<KeyMark mark={<span class={cn(PESSIMIZED, 'text-caution')} />}>
					The session or a recorded turn that it continues observed a plugin whole. Any
					edit of that plugin invalidates the case. A hover names each reason. It also
					names the recorded turn and the call when they apply.
				</KeyMark>
				<KeyMark mark={<span class={cn(DISCLOSED, 'text-muted-foreground')} />}>
					The prompt, a tool call, or a tool output named scripts that
					`dangerouslyDeclaredReads` declares. The reuse trusts that the declaration lists
					every file that they read. A hover names the scripts and each call or output.
				</KeyMark>
			</dd>
		</dl>
	);
}

/**
 * A mark of the legend, then what it means. The marks of every entry share one column. It is as wide
 * as the widest mark, so that no mark runs into its text and every text starts at the same edge.
 */
function KeyMark({ mark, children }: { mark: JSX.Element; children: JSX.Element }) {
	return (
		<>
			<span class="flex items-center">{mark}</span>
			<span>{children}</span>
		</>
	);
}

/** An entry of the legend that lists marks: its marks and their texts fill the two columns of the list. */
const KEY_LIST =
	'col-span-2 grid grid-cols-subgrid content-start items-center gap-y-1.5 text-muted-foreground';

/** An entry of the legend that only explains, across both columns. */
const KEY_TEXT = 'col-span-2 text-muted-foreground';
