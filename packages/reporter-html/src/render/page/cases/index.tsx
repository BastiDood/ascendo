import { formatDollarChange, formatRate } from '@ascendo/format';
import {
	graderComparisons,
	scoreDrops,
	pluginReadings,
	roleTitle,
	ROLES,
	type GraderComparison,
	type PluginReading,
	type Report,
	type RunRecord,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Change, DOT_REFERENCE, DOT_SUBJECT } from '@ascendo/ui/charts.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, PopoverButton, PopoverPanel } from '@ascendo/ui/popover.tsx';
import { RoleReliability } from '@ascendo/ui/role-reliability.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, SCORE_SCALE, UnavailableMark } from '@ascendo/ui/score.tsx';
import { ShiftPlots } from '@ascendo/ui/shift-plot.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { COMPARED } from '#render/page/ui/labels.ts';
import { PILL_BUTTON } from '#render/page/ui/marks.ts';

import { Attempts, PrerequisitePanels } from './attempts.tsx';
import {
	ConversationButton,
	MARK_LABEL,
	timelineMark,
	TIMELINE_MARKS,
} from './conversation/index.tsx';
import {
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
import { outcome, ReuseBadge, ReuseIcon, RunCell } from './marks.tsx';
import { costSample, passSample, meanSample } from './metrics.ts';
import { AllPassPreview } from './reliability.tsx';
import { reliabilityOf, type RoleCurves } from './role-curves.ts';
import type { CaseRow } from './runs.ts';
import { shiftsOf, type ShiftViews } from './shift.ts';
import { TriggerPills } from './triggers.tsx';

export { rowsOf, type CaseData } from './runs.ts';

const LEGEND = 'legend-cases';

const caseGrid = tv({
	base: cn(
		'case-grid overflow-x-auto text-xs whitespace-nowrap contain-[layout] *:min-h-9 *:items-center *:border-b',
		'@case-table/cases:grid @case-table/cases:*:grid @case-table/cases:*:grid-cols-subgrid @case-table/cases:*:col-span-full @case-table/cases:*:px-4',
		'@case-table/cases:[&_:is(.case-diagnostics,.case-name)]:me-6 @case-table/cases:[&_.case-name~:not(.case-score,[popover])]:ms-6',
		'@case-table/cases:[&_.case-score]:col-span-5 @case-table/cases:[&_.case-cost]:col-span-4 @case-table/cases:[&_.case-passed]:col-span-3',
		'@max-case-table/cases:[&>.case-head]:hidden @max-case-table/cases:[&>.case-line]:flex @max-case-table/cases:*:flex-wrap @max-case-table/cases:*:gap-x-3 @max-case-table/cases:*:gap-y-2 @max-case-table/cases:*:px-3',
		'@max-case-table/cases:[&_.case-name]:order-first @max-case-table/cases:[&_.case-name]:flex-[1_1_10rem] @max-case-table/cases:[&_.case-name]:whitespace-normal @max-case-table/cases:[&_.case-name]:wrap-anywhere',
		'@max-case-table/cases:[&_:is(.case-diagnostics,.case-cache)]:-order-1 @max-case-table/cases:[&_.case-facet]:order-last @max-case-table/cases:[&_.case-triggers]:order-last',
		'@max-case-table/cases:[&>.case-line>:empty]:hidden @max-case-table/cases:[&_.case-score]:basis-full @max-sm/cases:[&_.case-score>div>:first-child]:hidden',
	),
	variants: {
		diagnostics: {
			true: '@case-table/cases:grid-cols-[max-content_minmax(max-content,1fr)_repeat(16,max-content)]',
			false: '@case-table/cases:grid-cols-[minmax(max-content,1fr)_repeat(16,max-content)]',
		},
	},
});
const METRIC =
	'grid grid-flow-col auto-cols-max items-center @max-case-table/cases:has-[>:only-child]:hidden @max-case-table/cases:*:first:mr-1.5 gap-x-0.75 @case-table/cases:grid-cols-subgrid';
const LABEL = 'text-muted-foreground @case-table/cases:hidden';

/** Each Role gives spare width to the Case ID. Its metrics share a scale and aligned columns. */
export function CaseList({ report, rows }: { report: Report; rows: IteratorObject<CaseRow> }) {
	const drops = new Map(scoreDrops(report).map(drop => [drop.id, drop]));

	const lines = rows.map(row => {
		const { summary } = row;
		const readings = pluginReadings(summary, report.pin);
		const current = readings.find(({ source }) => source === 'Current');
		const findings = diagnosticsOf(row, current, drops.get(summary.id));
		const [primary] = findings;
		const severity = primary?.severity ?? UNFLAGGED_RANK;

		const triggerRows = readings.filter(
			({ runs, triggers }) => runs > 0 && triggers.length > 0,
		);
		const graders = graderComparisons(summary, report.pin);
		const { comparisons } = summary.enforcement;
		const requirements =
			graders.some(({ allowances }) => allowances.length > 0) || comparisons.length > 0;
		return { row, triggerRows, graders, findings, severity, requirements };
	});

	const byRole = Map.groupBy(lines, ({ row }) => row.summary.role);

	return (
		<>
			<PrerequisitePanels runs={report.runs} />
			<For each={ROLES}>
				{role => {
					const members = byRole.get(role);
					if (typeof members === 'undefined') return null;

					const columns = columnsOf(members);
					const reliability = reliabilityOf(report, role);
					let preview: JSX.Element;
					if (typeof reliability !== 'undefined') {
						const { curves, depth } = reliability;
						preview = <AllPassPreview curves={curves} depth={depth} />;
					}

					const shifts = shiftsOf(members.values().map(({ row }) => row));

					const ordered = members.sort((a, b) => {
						if (a.severity !== b.severity) return a.severity - b.severity;

						const first = a.row.summary.id;
						const second = b.row.summary.id;
						if (first === second) return 0;
						return first < second ? -1 : 1;
					});

					return (
						<details open class="group/role @container/cases text-xs">
							<summary class="flex min-h-10 cursor-pointer list-none items-center gap-2 overflow-x-auto whitespace-nowrap *:shrink-0 *:last:ml-auto border-b bg-muted/40 px-4 text-xs text-muted-foreground select-none hover:bg-muted/60">
								<span class="flex w-4">
									<span class="icon-[lucide--chevron-right] group-open/role:hidden" />
									<span class="hidden icon-[lucide--chevron-down] group-open/role:inline-block" />
								</span>
								<span class="font-semibold text-foreground">
									<RoleLabel role={role}>{roleTitle(role)}</RoleLabel>
								</span>
								<Pill compact kind="Cases" tone="neutral">
									<span class="font-semibold text-foreground tabular-nums">
										{members.length}
									</span>
								</Pill>
								<span class="empty:hidden group-open/role:hidden">{preview}</span>
							</summary>
							<Show when={typeof reliability !== 'undefined' || shifts.length > 0}>
								<RolePanel role={role} reliability={reliability} shifts={shifts} />
							</Show>
							<div class={caseGrid({ diagnostics: columns.has('diagnostics') })}>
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
							</div>
						</details>
					);
				}}
			</For>
		</>
	);
}

/** What a role shows before its cases: how reliably it passes and how each case shifted. */
function RolePanel({ role, reliability, shifts }: RolePanelProps) {
	const changes = (
		<Show when={shifts.length > 0}>
			<ShiftPlots role={role} views={shifts} />
		</Show>
	);
	return (
		<div class="flex flex-col items-center gap-2 border-b px-3 py-3">
			<Show
				when={reliability}
				keyed
				fallback={<div class="w-full max-w-[64ch] text-xs">{changes}</div>}
			>
				{({ curves, k }) => (
					<RoleReliability curves={curves} x={k}>
						{changes}
					</RoleReliability>
				)}
			</Show>
		</div>
	);
}

function columnsOf(lines: Iterable<Omit<CaseLineProps, 'report' | 'columns'>>) {
	const columns = new Set<CaseColumn>();
	for (const {
		row: { summary, means, runs, baseline },
		findings,
		requirements,
		graders,
		triggerRows,
	} of lines) {
		if (requirements || findings.length > 0) columns.add('diagnostics');
		if (summary.plugin.summary.runs > 0 || summary.baseline.summary.runs > 0) {
			columns.add('measured');
		}
		if (baseline.means.Cost !== null || means.Cost !== null) columns.add('cost');
		if (runs.length + baseline.runs.length > 0) columns.add('runs');
		if (graders.length > 0) columns.add('graders');
		if (triggerRows.length > 0) columns.add('triggers');
		if (typeof summary.reuse.plugin !== 'undefined') columns.add('cache');
	}
	return columns;
}

type CaseColumn = 'diagnostics' | 'cost' | 'runs' | 'measured' | 'graders' | 'triggers' | 'cache';
type CaseColumns = ReadonlySet<CaseColumn>;

function ColumnHeader({ columns }: { columns: CaseColumns }) {
	return (
		<div class="case-head font-medium text-muted-foreground">
			<Show when={columns.has('diagnostics')}>
				<span class="case-diagnostics">Diagnostics</span>
			</Show>
			<span class="case-name">Case</span>
			<Show when={columns.has('measured')}>
				<span class="case-score">{COMPARED}</span>
			</Show>
			<Show when={columns.has('cost')}>
				<span class="case-cost" title="Mean cost of a Run without an error">
					Cost
				</span>
			</Show>
			<Show when={columns.has('runs')}>
				<span>Runs</span>
			</Show>
			<Show when={columns.has('measured')}>
				<span title="Counted Runs with full credit" class="case-passed text-right">
					Passed
				</span>
			</Show>
			<Show when={columns.has('graders')}>
				<span title="Mean Score of each Grader with the Plugin">Graders</span>
			</Show>
			<Show when={columns.has('triggers')}>
				<span class="case-triggers">Triggers</span>
			</Show>
			<Show when={columns.has('cache')}>
				<span class="case-cache" title="Plugin Attempt reuse">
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
		<section id={name} class="case-line py-2.5 target:bg-muted/50">
			<Show when={columns.has('diagnostics')}>
				<div class="case-diagnostics flex min-h-5 items-center gap-1 *:shrink-0 @max-case-table/cases:flex-wrap">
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
						<PopoverPanel id={target} class="before:hidden">
							<div class="flex flex-col min-w-max gap-2 [&>div]:-mx-3">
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
			<span class="case-name flex items-center gap-2.5 [&>button]:shrink-0 @max-case-table/cases:flex-wrap">
				<code class={DIAGNOSTIC.caseId({ severity })}>{summary.id}</code>
				<Show when={summary.before.length > 0}>
					<ConversationButton
						id={summary.id}
						before={summary.before}
						runs={{ baseline: baseline.runs, plugin: runs }}
					/>
				</Show>
			</span>
			<Show when={columns.has('measured')}>
				<div class={cn('case-score', METRIC, '@case-table/cases:gap-x-0')}>
					<span class={LABEL}>Mean Score</span>
					<Metric track from={meanSample(reference)} to={meanSample(current)} />
				</div>
			</Show>
			<Show when={columns.has('cost')}>
				<div class={cn('case-cost', METRIC)}>
					<span class={LABEL}>Cost</span>
					<CostShift from={row.baseline.means.Cost} to={row.means.Cost} />
				</div>
			</Show>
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
			<Show when={columns.has('measured')}>
				<span
					class={cn('case-passed', METRIC)}
					title={
						typeof interval === 'undefined'
							? ''
							: `The pass rate of the Plugin lies between ${formatRate(interval.lower)} and ${formatRate(interval.upper)} with ${formatRate(report.confidence)} confidence.`
					}
				>
					<span class={LABEL}>Passed</span>
					<Metric from={passSample(reference)} to={passSample(current)} />
				</span>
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
				<div class="case-triggers flex items-center gap-1 *:shrink-0 @max-case-table/cases:flex-wrap">
					<TriggerPills id={summary.id} name={name} rows={triggerRows} />
				</div>
			</Show>
			<Show when={columns.has('cache')}>
				<span class="case-cache flex items-center justify-center">
					<ReuseIcon
						target={`cache-${name}`}
						condition="plugin"
						reuse={summary.reuse.plugin}
					/>
				</span>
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

	return (
		<Show when={available} fallback={<span />}>
			<Popover
				id={target}
				label={title}
				panelClass="[&>div:first-child]:-mx-3 @max-case-table/cases:gap-3 @max-case-table/cases:border-foreground/20 @max-case-table/cases:shadow-xl @max-case-table/cases:max-h-[88dvh] @max-case-table/cases:before:hidden"
				class="case-facet w-fit rounded-md hover:bg-muted"
				trigger={
					<Pill kind={title} kindClass="@case-table/cases:hidden" tone="neutral">
						<span class="flex min-h-6.5 items-center gap-1 py-1">{preview}</span>
					</Pill>
				}
			>
				<div class="sticky left-0 z-2 flex items-center gap-3 [&>:not(code)]:shrink-0 [&>code]:grow [&>code]:wrap-anywhere border-b bg-popover px-3 py-1.5 text-[0.8125rem] @case-table/cases:hidden">
					<strong>{title}</strong>
					<code>{caseId}</code>
					<button
						type="button"
						aria-label="Close"
						popovertarget={encodeURIComponent(target)}
						popovertargetaction="hide"
						class="flex size-9 items-center justify-center"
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
	if (from === null && to === null) return null;

	let badge: JSX.Element;
	if (from !== null && to !== null) {
		badge = <Change delta={to - from} format={formatDollarChange} lowerIsBetter />;
	}
	return (
		<>
			<Metric from={costSample(from)} to={costSample(to)} />
			{badge}
		</>
	);
}

/** One cell for each attempt of a condition, colored by its score. */
function RunStrip({ runs }: { runs: readonly RunRecord[] }) {
	return (
		<span class="flex min-h-2.5 items-center gap-0.5 *:shrink-0">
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
	/** Absent when no condition has two attempts in every case. */
	readonly reliability: RoleCurves | undefined;
	readonly role: string;
	readonly shifts: ShiftViews;
}

/** The score scale and the key to the symbols in the Case rows. */
export function CaseLegend() {
	return (
		<span class="flex items-center gap-3 text-xs text-muted-foreground @max-2xl/section:[&>span]:hidden *:flex *:items-center *:gap-1.5">
			<For each={SCORE_SCALE}>
				{({ label, fill }) => (
					<span>
						<span class={cn('size-2.5 rounded-xs', fill)} />
						{label}
					</span>
				)}
			</For>
			<span>
				<UnavailableMark />
				Unavailable
			</span>
			<PopoverButton
				id={LEGEND}
				label="Open the legend of the cases."
				class="h-6 rounded-md border px-2 text-foreground hover:bg-muted"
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
			<dl class="grid min-w-max whitespace-nowrap grid-cols-[max-content_1fr] gap-3 text-sm @2xl/report:grid-cols-[1fr_max-content_max-content] [&>dt]:font-medium @max-2xl/report:[&>dt]:col-span-full [&>dd]:col-span-2 [&>dd]:grid [&>dd]:grid-cols-subgrid [&>dd]:items-center [&>dd]:gap-y-1.5 [&>dd]:text-muted-foreground">
				<dt>Scores</dt>
				<dd>
					<For each={SCORE_SCALE}>
						{({ label, fill }) => (
							<KeyMark mark={<span class={cn('size-2.5 rounded-xs', fill)} />}>
								{label}
							</KeyMark>
						)}
					</For>
				</dd>
				<dt>Runs</dt>
				<dd>
					<KeyMark mark={<span class={DOT_REFERENCE} />}>Baseline on Top</KeyMark>
					<KeyMark mark={<span class={DOT_SUBJECT} />}>Plugin Below</KeyMark>
					<KeyMark mark={<Cell fill={outcome.cell({ status: 'blocked' })} />}>
						Blocked
					</KeyMark>
					<KeyMark mark={<Cell fill={outcome.cell({ status: 'interrupted' })} />}>
						Interrupted
					</KeyMark>
					<KeyMark mark={<Cell fill={outcome.cell({ status: 'errored' })} />}>
						Errored
					</KeyMark>
					<KeyMark mark={<UnavailableMark />}>Grader Evidence Unavailable</KeyMark>
				</dd>
				<dt>Earlier Messages</dt>
				<dd>
					<For each={TIMELINE_MARKS}>
						{mark => (
							<KeyMark mark={<span class={timelineMark.icon({ mark })} />}>
								{MARK_LABEL[mark]}
							</KeyMark>
						)}
					</For>
				</dd>
				<dt>Diagnostics</dt>
				<dd>
					<KeyMark mark={<span class="icon-[lucide--list-checks]" />}>
						Grader Requirements
					</KeyMark>
					<For each={DIAGNOSTIC_KEY}>
						{({ icon, label }) => (
							<KeyMark mark={<span class={icon} />}>{label}</KeyMark>
						)}
					</For>
				</dd>
				<dt>Cache</dt>
				<dd>
					<KeyMark mark={<ReuseBadge reused label="Reused" />}>Reused</KeyMark>
					<KeyMark mark={<ReuseBadge reused={false} label="Rerun" />}>Rerun</KeyMark>
				</dd>
			</dl>
		</PopoverPanel>
	);
}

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
