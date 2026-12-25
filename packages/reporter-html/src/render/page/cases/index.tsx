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
	type SizedVerdict,
	type RunRecord,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { changeBadge, DOT_REFERENCE, DOT_SUBJECT } from '@ascendo/ui/charts.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, PopoverButton, PopoverPanel } from '@ascendo/ui/popover.tsx';
import { RoleReliability, type Reliability } from '@ascendo/ui/role-reliability.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, SCORE_SCALE, UnavailableMark } from '@ascendo/ui/score.tsx';
import { ShiftPlot, type CaseShift } from '@ascendo/ui/shift-plot.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { TriggerSummary, triggerTotals } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { COMPARED } from '#render/page/ui/labels.ts';
import { PILL_BUTTON, OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT } from '#render/page/ui/marks.ts';
import { sharedStarts } from '#render/page/ui/starts.ts';

import { Attempts } from './attempts.tsx';
import {
	TriggerDetails,
	ComparisonTable,
	RequirementTable,
	DIAGNOSTIC_KEY,
	UNFLAGGED_RANK,
	Diagnostic,
	diagnosticsOf,
	type Finding,
	DIAGNOSTIC,
} from './diagnostics.tsx';
import { GraderDots, GraderTable, Metric } from './graders.tsx';
import { CELL_INTERRUPTED, CELL_ERRORED, ReuseBadge, ReuseIcon, RunCell } from './marks.tsx';
import { passSample, scoreSample } from './metrics.ts';
import {
	AllPassPreview,
	curvesOf,
	kAxisOf,
	type KAxis,
	shortfallOf,
	type Shortfall,
} from './reliability.tsx';
import { rowsOf, type CaseRow } from './runs.ts';
import { shiftsOf } from './shift.ts';

const LEGEND = 'legend-cases';

const DIAGNOSTICS =
	'case-diagnostics col-start-1 flex min-h-5 max-w-36 flex-wrap items-center gap-1 pe-2 @max-case-table:empty:hidden @max-case-table:max-w-24 @max-case-table:pe-0 @max-case-table:[&_button]:min-h-8.5';
const SCORE = '@case-table:col-start-3 @case-table:ms-3 @6xl:ms-6';
const COST = '@case-table:col-span-4 @case-table:col-start-4 @case-table:ms-3 @6xl:ms-6';
const PASSED = 'col-span-3 col-start-9 row-start-1 ms-2 @6xl:ms-6';
const RUNS = '@case-table:col-start-8 @case-table:ms-6';
const GRADERS = '@case-table:col-start-12 @case-table:ms-6';
const TRIGGERS = '@case-table:col-start-13 @case-table:ms-6';
const CACHE = '@case-table:col-start-14 @case-table:ms-6';
const LABEL = 'text-muted-foreground @case-table:hidden';
const CASE_ROW = cn(
	'case-line col-span-full grid min-h-9 items-center border-b text-xs target:bg-muted/50',
	'grid-cols-[auto_minmax(0,1fr)_auto] gap-2 px-3.5 pt-2 pb-3.5',
	'@xs:@max-xl:grid-cols-[auto_minmax(0,1fr)_auto_auto]',
	'@xl:px-4 @xl:py-2.5 @2xl:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] @2xl:gap-x-3',
	'@case-table:grid-cols-subgrid @case-table:gap-0 @case-table:px-2 @case-table:py-1 @case-table:whitespace-nowrap',
);
const metric = tv({
	base: 'flex flex-wrap items-center gap-[0.4rem] @case-table:grid @case-table:grid-cols-subgrid @case-table:gap-x-0.75',
	variants: {
		kind: {
			score: cn(
				'case-score justify-between @max-xl:[grid-area:2/1/3/-1] @xl:@max-2xl:[grid-area:2/1/3/3] @xl:justify-start @xl:gap-4',
				'@2xl:@max-case-table:[grid-area:1/3/2/6] @2xl:@max-case-table:justify-self-end @2xl:@max-case-table:mr-20',
				SCORE,
			),
			cost: cn(
				'case-cost @max-case-table:has-[>:only-child]:hidden @max-xs:[grid-area:3/1/4/-1] @max-xs:justify-between @xs:@max-xl:[grid-area:3/1/4/4]',
				'@xl:@max-2xl:[grid-area:2/3] @xl:@max-case-table:gap-3 @2xl:@max-case-table:[grid-area:2/5] @2xl:@max-case-table:justify-self-end',
				COST,
			),
			passed: cn(
				'case-passed @max-case-table:has-[>:only-child]:hidden @max-case-table:justify-end @max-case-table:ms-0 @max-xs:[grid-area:4/1/5/-1]',
				'@xs:@max-xl:[grid-area:3/4] @xl:@max-2xl:[grid-area:3/3] @xl:@max-case-table:justify-self-end @2xl:@max-case-table:[grid-area:2/4]',
				PASSED,
			),
		},
	},
});
const FACETS = cn(
	'case-facets mt-1 flex flex-wrap gap-3.5 @max-xs:gap-2.5 @case-table:contents',
	'@max-xs:[grid-area:5/1/6/-1] @xs:@max-xl:[grid-area:4/1/5/-1] @xl:@max-2xl:[grid-area:3/1/4/3] @2xl:@max-case-table:[grid-area:2/1/3/4]',
);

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
			const { comparisons } = summary.enforcement;
			const requirements =
				graders.some(({ allowances }) => allowances.length > 0) ||
				(typeof comparisons !== 'undefined' && comparisons.length > 0);
			return { row, triggerRows, graders, findings, severity, requirements };
		})
		.toArray();

	const columns = new Set<CaseColumn>();
	for (const {
		row: { summary, costs, runs, baseline },
		findings,
		requirements,
		graders,
		triggerRows,
	} of lines) {
		if (requirements || findings.length > 0) columns.add('diagnostics');
		if (summary.plugin.summary.runs > 0 || summary.baseline.summary.runs > 0) {
			columns.add('measured');
		}
		if (costs.from !== null || costs.to !== null) columns.add('cost');
		if (runs.length + baseline.runs.length > 0) columns.add('runs');
		if (graders.length > 0) columns.add('graders');
		if (triggerRows.length > 0) columns.add('triggers');
		if (typeof summary.reuse.plugin !== 'undefined') columns.add('cache');
	}

	const byRole = Map.groupBy(lines, ({ row }) => row.summary.role);
	const curves = curvesOf(report);

	return (
		<div class="@container/cases overflow-x-auto text-xs">
			<div class="case-grid grid min-w-0 grid-cols-[max-content_minmax(0,1fr)_repeat(12,max-content)]">
				<For each={ROLES}>
					{role => {
						const members = byRole.get(role);
						if (typeof members === 'undefined') return null;

						const verdict = report.verdicts.find(verdict => verdict.role === role);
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
									<CasesPill count={members.length} verdict={verdict} />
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
									{({ row, triggerRows, graders, findings, requirements }) => (
										<CaseLine
											row={row}
											report={report}
											columns={columns}
											triggerRows={triggerRows}
											graders={graders}
											findings={findings}
											requirements={requirements}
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

/** The cases of a role. When some share a first turn, the distinct starts out of the counted cases replace the count. */
function CasesPill({ count, verdict }: { count: number; verdict: SizedVerdict | undefined }) {
	return (
		<Show
			when={typeof verdict !== 'undefined' && sharedStarts(verdict)}
			keyed
			fallback={
				<Pill compact kind="Cases" tone="neutral">
					<span class="font-semibold text-foreground tabular-nums">{count}</span>
				</Pill>
			}
		>
			{({ starts, cases, state, title }) => (
				<Pill
					compact
					kind="Starts"
					tone={state === 'short' ? 'caution' : 'neutral'}
					title={title}
				>
					<span class="font-semibold text-foreground tabular-nums">
						{starts}
						<span class="font-normal text-muted-foreground">/{cases}</span>
					</span>
				</Pill>
			)}
		</Show>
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
		<div class="case-head @max-case-table:hidden col-span-full grid h-7 grid-cols-subgrid items-center border-b px-2 text-xs whitespace-nowrap text-muted-foreground">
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

function CaseLine({
	row,
	report,
	columns,
	graders,
	triggerRows,
	findings,
	requirements,
}: CaseLineProps) {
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
	const target = `requirements-${name}`;

	return (
		<section id={name} class={CASE_ROW}>
			<Show when={columns.has('diagnostics')}>
				<div class={DIAGNOSTICS}>
					<For each={findings}>
						{finding => <Diagnostic id={summary.id} finding={finding} />}
					</For>
					<Show when={requirements}>
						<Show when={!findings.some(finding => finding.requirements === true)}>
							<PopoverButton
								id={target}
								label={`Grader Requirements for ${summary.id}`}
								class={cn(PILL_BUTTON, 'min-h-7')}
								trigger={
									<Badge
										class={cn(TONE_NEUTRAL, 'text-muted-foreground')}
										icon="icon-[lucide--list-checks]"
										title="Grader Requirements"
									>
										<span class="sr-only">Grader Requirements</span>
									</Badge>
								}
							/>
						</Show>
						<PopoverPanel id={target} class="max-w-[calc(100dvw-1.5rem)] max-sm:w-88">
							<div class="shrink-0">
								<RequirementTable
									caseId={summary.id}
									graders={graders}
									runs={runs}
								/>
								<ComparisonTable rows={comparisons} graders={graders} />
							</div>
						</PopoverPanel>
					</Show>
				</div>
			</Show>
			<span
				class={cn(
					'case-name row-start-1 whitespace-normal wrap-anywhere',
					// An empty first column would still indent the name by its gap.
					findings.length > 0 || requirements
						? 'col-start-2'
						: 'col-span-2 col-start-1 @case-table:col-span-1 @case-table:col-start-2',
				)}
			>
				<code class={DIAGNOSTIC.caseId({ severity })}>{summary.id}</code>
			</span>
			<Show when={columns.has('measured')}>
				<div class={metric({ kind: 'score' })}>
					<span class={LABEL}>{COMPARED}</span>
					<Metric
						track
						from={scoreSample(reference.mean)}
						to={scoreSample(current.mean)}
					/>
				</div>
			</Show>
			<Show when={columns.has('cost')}>
				<div class={metric({ kind: 'cost' })}>
					<span class={LABEL}>Cost</span>
					<CostShift {...row.costs} />
				</div>
			</Show>
			<Show when={columns.has('measured')}>
				<span
					class={metric({ kind: 'passed' })}
					title={
						typeof interval === 'undefined'
							? ''
							: `The pass rate of the Plugin lies between ${formatRate(interval.lower)} and ${formatRate(interval.upper)} with ${formatRate(report.confidence)} confidence.`
					}
				>
					<span class={cn(LABEL, '@max-xs:mr-auto')}>Passed</span>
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
				<div class={FACETS}>
					<Show when={columns.has('runs')}>
						<Facet
							caseId={summary.id}
							title="Attempts"
							available={runs.length + baseline.runs.length > 0}
							preview={
								<span class="flex flex-col gap-0.5">
									<For each={[baseline.runs, runs]}>
										{own => (
											<Show when={own.length > 0}>
												<RunStrip runs={own} />
											</Show>
										)}
									</For>
								</span>
							}
						>
							<Attempts id={summary.id} row={row} />
						</Facet>
					</Show>
					<Show when={columns.has('graders')}>
						<Facet
							caseId={summary.id}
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
								'case-triggers flex flex-wrap items-center gap-1 @max-xl:ml-auto @max-case-table:justify-end @max-case-table:empty:hidden @case-table:max-w-36',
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
											class={cn(
												PILL_BUTTON,
												'min-h-7 gap-1 @max-case-table:min-h-8.5',
											)}
											trigger={
												<>
													<Show when={first.source === 'Pin'}>Pin</Show>
													<TriggerSummary
														{...triggerTotals(
															first.runs,
															first.triggers,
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
				</div>
				<Show when={columns.has('cache')}>
					<span
						class={cn(
							CACHE,
							'case-cache flex items-center justify-center @max-case-table:justify-self-end @max-xs:[grid-area:1/3] @xs:@max-xl:[grid-area:1/4] @xl:@max-2xl:[grid-area:1/3] @2xl:@max-case-table:[grid-area:1/5]',
						)}
					>
						<ReuseIcon
							target={`cache-${name}`}
							condition="plugin"
							reuse={summary.reuse.plugin}
						/>
					</span>
				</Show>
			</Show>
		</section>
	);
}

interface FacetProps {
	readonly caseId: string;
	readonly title: string;
	readonly available: boolean;
	readonly preview: JSX.Element;
	readonly children: JSX.Element;
}

/** Keep the Case and its neighbors in place while the User inspects the evidence. */
function Facet({ caseId, title, available, preview, children }: FacetProps) {
	const target = `${title}-case-${caseId}`;
	const slot = title === 'Attempts' ? RUNS : GRADERS;
	return (
		<Show when={available} fallback={<span class={cn(slot, '@max-case-table:hidden')} />}>
			<Popover
				id={target}
				label={title}
				panelClass="@max-case-table:border-foreground/20 @max-case-table:shadow-xl @max-case-table:@container/detail @max-case-table:w-184 @max-case-table:max-w-[calc(100dvw-1.5rem)] @max-case-table:max-h-[88dvh] @max-case-table:before:hidden"
				class={cn(
					slot,
					'case-facet flex min-h-7 w-fit max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 hover:bg-muted',
					'@max-case-table:min-w-0 @max-case-table:justify-center @max-case-table:py-1 @max-xl:flex-col @max-xl:px-1 @max-xl:basis-22 @max-xs:basis-18 @xl:@max-case-table:flex-wrap @xl:@max-case-table:min-h-9',
				)}
				trigger={
					<>
						<span class={LABEL}>{title}</span>
						<span class="flex max-w-full flex-wrap items-center justify-center gap-1 *:max-w-full @max-xl:flex-1">
							{preview}
						</span>
					</>
				}
			>
				<div class="sticky top-0 z-2 -mx-3 mb-3 flex items-center justify-between gap-3 border-b bg-popover px-3 py-1.5 text-[0.8125rem] @case-table/cases:hidden">
					<strong>{title}</strong>
					<code class="min-w-0 wrap-anywhere">{caseId}</code>
					<button
						type="button"
						aria-label="Close"
						popovertarget={encodeURIComponent(target)}
						popovertargetaction="hide"
						class="flex size-9 shrink-0 items-center justify-center"
					>
						<span class="icon-[lucide--x]" />
					</button>
				</div>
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
			<span class="flex flex-wrap items-center gap-1 @case-table:contents">
				<span class="justify-self-end text-muted-foreground">{formatDollars(from)}</span>
				<span class="justify-self-center text-muted-foreground">{'\u2192'}</span>
				<span class="justify-self-start">{formatDollars(to)}</span>
				<Badge class={cn(changeBadge(-delta), '@max-case-table:ms-0.5')}>
					{formatDollarChange(delta)}
				</Badge>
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
		<span class={cn('contents', 'text-muted-foreground')} title={title}>
			<span class={alignment}>{formatDollars(value)}</span>
		</span>
	);
}

/** One cell for each attempt of a condition, colored by its score. */
function RunStrip({ runs }: { runs: readonly RunRecord[] }) {
	return (
		<span class="flex min-h-2.5 max-w-42 flex-wrap items-center gap-0.5">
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
	readonly requirements: boolean;
}

interface RolePanelProps {
	/** The curves of the conditions of the role; empty without two attempts in every case. */
	readonly curves: readonly Reliability[];
	/** The axis of k of the role; null without curves. */
	readonly k: KAxis;
	/** The errored runs that end the curves before the planned runs; absent when nothing ends them early. */
	readonly shortfall: Shortfall | undefined;
	readonly shifts: readonly CaseShift[];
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
			<span class="flex items-center gap-1.5">
				<UnavailableMark />
				Unavailable
			</span>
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
					<KeyMark mark={<span class={DOT_REFERENCE} />}>Baseline on Top</KeyMark>
					<KeyMark mark={<span class={DOT_SUBJECT} />}>Plugin Below</KeyMark>
					<KeyMark mark={<Cell fill={CELL_INTERRUPTED} />}>Interrupted</KeyMark>
					<KeyMark mark={<Cell fill={CELL_ERRORED} />}>Errored</KeyMark>
					<KeyMark mark={<UnavailableMark />}>Check Evidence Unavailable</KeyMark>
				</dd>
				<dt class="font-medium">Diagnostics</dt>
				<dd class={KEY_LIST}>
					<KeyMark mark={<span class="icon-[lucide--list-checks]" />}>
						Grader Requirements
					</KeyMark>
					<For each={DIAGNOSTIC_KEY}>
						{({ icon, label }) => (
							<KeyMark mark={<span class={icon} />}>{label}</KeyMark>
						)}
					</For>
				</dd>
				<dt class="font-medium">Cache</dt>
				<dd class={KEY_LIST}>
					<KeyMark mark={<ReuseBadge reused label="Reused" />}>Reused</KeyMark>
					<KeyMark mark={<ReuseBadge reused={false} label="Rerun" />}>Rerun</KeyMark>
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
