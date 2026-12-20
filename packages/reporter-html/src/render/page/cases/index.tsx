import { formatDollarChange, formatDollars, formatRate } from '@ascendo/format';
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
} from '@ascendo/reporter';
import { changeBadge, DOT_REFERENCE, DOT_SUBJECT } from '@ascendo/ui/charts.tsx';
import { Popover, PopoverButton, PopoverPanel } from '@ascendo/ui/popover.tsx';
import { RoleReliability, type Reliability } from '@ascendo/ui/role-reliability.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, SCORE_SCALE } from '@ascendo/ui/score.tsx';
import { ShiftPlot } from '@ascendo/ui/shift-plot.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { TriggerSummary, triggerTotals } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { COMPARED } from '#render/page/ui/labels.ts';
import { PILL_BUTTON, OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT } from '#render/page/ui/marks.ts';

import { Attempts } from './attempts.tsx';
import {
	TriggerDetails,
	ComparisonTable,
	diagnosticKey,
	UNFLAGGED_RANK,
	Diagnostic,
	diagnosticsOf,
	type Finding,
	diagnostic,
} from './diagnostics.tsx';
import { GraderDots, GraderTable, Metric } from './graders.tsx';
import {
	CELL_INTERRUPTED,
	CELL_ERRORED,
	GenerationBadge,
	GenerationIcon,
	RunCell,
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
			const [primary] = findings;
			const severity = primary?.severity ?? UNFLAGGED_RANK;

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
				<For each={ROLES}>
					{role => {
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
								<For each={ordered}>
									{({ row, triggerRows, graders, findings }) => (
										<CaseLine
											row={row}
											report={report}
											columns={columns}
											triggerRows={triggerRows}
											graders={graders}
											findings={findings}
										/>
									)}
								</For>
							</details>
						);
					}}
				</For>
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
	const {
		plugin,
		enforcement: { comparisons },
	} = summary;
	const current = plugin.summary;
	const reference = baseline.result.summary;
	const { interval } = current;
	const name = `case-${summary.id}`;
	const [primary] = findings;
	const severity = primary?.severity;

	return (
		<section
			id={name}
			class="case-line @max-[68rem]:gap-y-1 col-span-full grid min-h-9 grid-cols-subgrid items-center border-b px-2 py-1 text-xs whitespace-nowrap target:bg-muted/50"
		>
			<Show when={columns.has('diagnostics')}>
				<div class={DIAGNOSTICS}>
					<For each={findings}>
						{finding => <Diagnostic id={summary.id} finding={finding} />}
					</For>
				</div>
			</Show>
			<span class="case-name col-start-2 row-start-1 whitespace-normal wrap-anywhere">
				<code class={diagnostic.caseId({ severity })}>{summary.id}</code>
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
							<div
								class={typeof comparisons === 'undefined' ? 'contents' : 'shrink-0'}
							>
								<GraderTable id={name} graders={graders} />
								<ComparisonTable
									rows={comparisons}
									graders={graders}
									findings={findings}
								/>
							</div>
						</Facet>
					</Show>
					<Show when={columns.has('triggers')}>
						<div
							class={cn(
								TRIGGERS,
								'case-triggers flex flex-wrap items-center gap-1 @min-[52rem]:max-w-36 @max-[52rem]:justify-center',
							)}
						>
							<For each={[false, true]}>
								{unexpected => {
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
														{...triggerTotals(
															first.triggers,
															first.runs,
														)}
													/>
												</>
											}
										>
											<TriggerDetails rows={rows} caseId={summary.id} />
										</Popover>
									);
								}}
							</For>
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
			<For each={runs}>{run => <RunCell run={run} />}</For>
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

/** The score scale and the key to the symbols in the Case rows. */
export function CaseLegend() {
	return (
		<span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
			<For each={SCORE_SCALE}>
				{({ label, fill }) => (
					<span class="flex items-center gap-1.5">
						<span class={cn('size-2.5 rounded-xs', fill)} />
						{label}
					</span>
				)}
			</For>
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

/** Keep the panel outside the summary so a click inside it leaves the section open. */
export function CaseLegendPanel() {
	return (
		<PopoverPanel id={LEGEND}>
			<dl class="grid max-w-[min(24rem,calc(100vw-3rem))] grid-cols-[auto_auto_minmax(0,1fr)] gap-x-3 gap-y-3 text-sm">
				<dt class="font-medium">Runs</dt>
				<dd class={KEY_LIST}>
					<KeyMark mark={<span class={DOT_REFERENCE} />}>Baseline on top</KeyMark>
					<KeyMark mark={<span class={DOT_SUBJECT} />}>Plugin below</KeyMark>
					<KeyMark mark={<Cell fill={CELL_INTERRUPTED} />}>Interrupted</KeyMark>
					<KeyMark mark={<Cell fill={CELL_ERRORED} />}>Errored</KeyMark>
				</dd>
				<dt class="font-medium">Diagnostics</dt>
				<dd class={KEY_LIST}>
					<For each={diagnosticKey}>
						{({ icon, label }) => (
							<KeyMark mark={<span class={icon} />}>{label}</KeyMark>
						)}
					</For>
				</dd>
				<dt class="font-medium">Cache</dt>
				<dd class={KEY_LIST}>
					<KeyMark mark={<GenerationBadge reused label="Reused" />}>Reused</KeyMark>
					<KeyMark mark={<GenerationBadge reused={false} label="Rerun" />}>Rerun</KeyMark>
				</dd>
			</dl>
		</PopoverPanel>
	);
}

const KEY_LIST = 'col-span-2 grid grid-cols-subgrid items-center gap-y-1.5 text-muted-foreground';

function KeyMark({ mark, children }: { mark: JSX.Element; children: string }) {
	return (
		<>
			<span aria-hidden="true" class="flex items-center justify-center">
				{mark}
			</span>
			<span>{children}</span>
		</>
	);
}
