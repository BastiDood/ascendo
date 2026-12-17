import {
	conditionLabel,
	graderComparisons,
	passDrops,
	roleTitle,
	ROLES,
	triggerName,
	type GraderComparison,
	type PassDrop,
	type Report,
	type ReportedCase,
	type RunRecord,
} from '@ascendo/core';
import {
	formatDollarChange,
	formatDollars,
	formatGain,
	formatPassCount,
	formatRate,
} from '@ascendo/format';
import { Change, changeBadge, DOT_REFERENCE, DOT_SUBJECT, Shift } from '@ascendo/ui/charts.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { PopoverButton, PopoverPanel } from '@ascendo/ui/popover.tsx';
import { RoleReliability, type Reliability } from '@ascendo/ui/role-reliability.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, SCORE_SCALE, scoreFill } from '@ascendo/ui/score.tsx';
import { ShiftPlot } from '@ascendo/ui/shift-plot.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { TriggerBadge, TriggerButton, TriggerPanel } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { COMPARED } from '#html/client/ui/labels.ts';
import {
	OUTCOME_ERRORED_ICON,
	OUTCOME_ERRORED_TEXT,
	OUTCOME_INTERRUPTED_ICON,
	OUTCOME_INTERRUPTED_TEXT,
} from '#html/client/ui/marks.ts';

import { Attempts } from './attempts.tsx';
import { meanCostOf } from './cost.ts';
import { CaseDiagnostics, PassWarning } from './diagnostics.tsx';
import {
	CACHED,
	CELL_INTERRUPTED,
	CELL_ERRORED,
	FLAG,
	FlagIcon,
	GENERATION,
	GenerationIcon,
	DISCLOSED,
	PESSIMIZED,
	RunCell,
	STALE_ICON,
	STALE_LABEL,
} from './marks.tsx';
import { AllPassPreview, curvesOf, kAxisOf, shortfallOf, type Shortfall } from './reliability.tsx';
import { rowsOf, type CaseRow } from './runs.ts';
import { shiftsOf } from './shift.ts';

const LEGEND = 'legend-cases';

const CRITICAL = 'icon-[lucide--triangle-alert] text-loss';
const UNRESOLVED = 'icon-[lucide--circle-alert] text-orange-700 dark:text-orange-400';
const SEVERITY_CRITICAL = -1;
const SEVERITY_UNRESOLVED = 0;
const SEVERITY_LOST_MAJORITY = 1;
const SEVERITY_PASS_RATE_DROP = 2;
const SEVERITY_NONE = 3;
type Severity = ReturnType<typeof severityOf>;

/**
 * Every case of the report, grouped by role, one line each. A role opens into its reliability and
 * the shift of each of its cases, then its cases. A line opens into the attempts of the case. The
 * header and every line are subgrids of one grid, so that each column fits its widest cell and the
 * triggers take the rest of the width.
 */
export function CaseList({ report }: { report: Report }) {
	const rows = rowsOf(report);
	const byRole = Map.groupBy(rows, ({ summary }) => summary.role);
	const dropsByCase = Map.groupBy(passDrops(report), ({ id }) => id);
	// Graders belong to their case. The list therefore gives them one cell rather than a column each.
	const template = 'repeat(7, max-content) minmax(max-content, 1fr)';
	const curves = curvesOf(report);
	return (
		<div class="@container overflow-x-auto text-xs">
			<div
				class="grid min-w-max gap-x-4 @6xl:gap-x-8"
				style={{ 'grid-template-columns': template }}
			>
				{ROLES.map(role => {
					const members = byRole.get(role) ?? [];
					const roleCurves = curves.get(role) ?? [];
					const k = kAxisOf(roleCurves);
					const shortfall = shortfallOf(report, role, roleCurves);
					const shifts = shiftsOf(members);
					const ordered = members
						.map(row => {
							const drops = dropsByCase.get(row.summary.id) ?? [];
							const severity = severityOf(row.summary, drops);
							return { row, drops, severity } as const;
						})
						.sort((a, b) => {
							if (a.severity !== b.severity) return a.severity - b.severity;
							const first = a.row.summary.id;
							const second = b.row.summary.id;
							if (first === second) return 0;
							return first < second ? -1 : 1;
						});
					return (
						<Show when={members.length > 0}>
							<details
								open
								class="group/role col-span-full grid grid-cols-subgrid details-content:col-span-full details-content:grid details-content:grid-cols-subgrid"
							>
								<summary class="col-span-full flex h-8 cursor-pointer list-none items-center gap-2 border-b bg-muted/40 px-2 text-xs text-muted-foreground select-none hover:bg-muted/60">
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
									<span class="ml-4 empty:hidden">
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
								<ColumnHeader />
								{ordered.map(({ row, drops, severity }) => (
									<CaseLine
										row={row}
										report={report}
										drops={drops}
										severity={severity}
									/>
								))}
							</details>
						</Show>
					);
				})}
			</div>
		</div>
	);
}

function severityOf({ enforcement, plugin }: ReportedCase, drops: readonly PassDrop[]) {
	if (enforcement.failed.length > 0) return SEVERITY_CRITICAL;
	if (enforcement.unresolved.length > 0 || plugin.summary.runs === 0) return SEVERITY_UNRESOLVED;
	if (drops.some(({ lostMajority }) => lostMajority)) return SEVERITY_LOST_MAJORITY;
	return drops.length > 0 ? SEVERITY_PASS_RATE_DROP : SEVERITY_NONE;
}

/** What a role shows before its cases: how reliably it passes and how each case shifted. */
function RolePanel({ curves, k, shortfall, shifts }: RolePanelProps) {
	return (
		<div class="col-span-full border-b">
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
	return (
		<span
			class="flex items-center gap-1.5"
			title={`${errored === 1 ? 'A run' : `${errored} runs`} errored. \`pass^k\` therefore ends at \`k = ${depth}\` of ${planned} planned runs. The next \`asc run full\` runs them again.`}
		>
			<span class={cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT)} />
			{errored} {errored === 1 ? 'Error' : 'Errors'}
		</span>
	);
}

/** The names of the columns of the case lines, right above the lines of each role. */
function ColumnHeader() {
	return (
		<div class="col-span-full grid h-7 grid-cols-subgrid items-center border-b px-2 text-xs whitespace-nowrap text-muted-foreground">
			<span />
			<span>Case</span>
			<span>{COMPARED}</span>
			<span title="The mean cost of a completed attempt.">Cost</span>
			<span>Runs</span>
			<span
				class="text-right"
				title="The completed attempts that scored 100%, out of all completed attempts."
			>
				Passed
			</span>
			<span title="The mean score of each grader of the case with the plugin.">Graders</span>
			<span>Triggers</span>
		</div>
	);
}

function CaseLine({ row, report, drops, severity }: CaseLineProps) {
	const { confidence, pin } = report;
	const { summary, baseline, runs } = row;
	const { plugin, flags, triggers } = summary;
	const { runs: total, passes, interval, mean } = plugin.summary;
	const graders = graderComparisons(summary);
	const popover = `graders-${summary.id}`;
	const firing = {
		id: `case-triggers-${summary.id}`,
		runs: total,
		results: [
			...triggers.expected.map(trigger => ({
				name: triggerName(trigger),
				fired: trigger.fired,
			})),
			...triggers.unexpected.map(trigger => ({
				name: triggerName(trigger),
				fired: trigger.fired,
				unexpected: true as const,
			})),
		],
	};
	return (
		<>
			<details
				id={`case-${summary.id}`}
				class="group col-span-full grid scroll-mt-24 grid-cols-subgrid border-b target:bg-muted/50 details-content:col-span-full"
			>
				<summary class="col-span-full grid h-9 cursor-pointer list-none grid-cols-subgrid items-center px-2 whitespace-nowrap group-open:bg-muted/20 hover:bg-muted/40">
					<span class="flex w-4 text-muted-foreground">
						<CaseMark severity={severity} />
					</span>
					<span class="flex items-center gap-2">
						<span
							class={cn('font-mono', {
								'text-loss': severity === SEVERITY_CRITICAL,
								'text-orange-700 dark:text-orange-400':
									severity >= SEVERITY_UNRESOLVED &&
									severity <= SEVERITY_LOST_MAJORITY,
								'text-caution': severity === SEVERITY_PASS_RATE_DROP,
							})}
						>
							{summary.id}
						</span>
						<span class="ml-auto flex items-center gap-2 pl-1 empty:hidden">
							{flags.map(flag => (
								<FlagIcon flag={flag} />
							))}
							<GenerationIcon
								condition="plugin"
								generation={summary.generations.plugin}
							/>
						</span>
					</span>
					<Shift from={baseline.result.summary.mean} to={mean} change />
					<CostShift from={meanCostOf(baseline.runs)} to={meanCostOf(runs)} />
					<span class="flex flex-col gap-0.5">
						<RunStrip runs={baseline.runs} />
						<RunStrip runs={runs} />
					</span>
					<span
						class="flex justify-end gap-1.5"
						title={
							typeof interval === 'undefined'
								? ''
								: `The pass rate of the plugin lies between ${formatRate(interval.lower)} and ${formatRate(interval.upper)} with ${formatRate(confidence)} confidence.`
						}
					>
						<Show when={baseline.result.summary.runs !== 0}>
							<span class="text-muted-foreground">
								{baseline.result.summary.passes}/{baseline.result.summary.runs}{' '}
								{'→'}
							</span>
						</Show>
						{total === 0 ? null : `${passes}/${total}`}
					</span>
					<GraderDots id={popover} graders={graders} />
					<Show when={total > 0} fallback={<span />}>
						<TriggerButton {...firing} />
					</Show>
				</summary>
				<div class="sticky left-0 w-[100cqw] overflow-x-auto border-t bg-muted/20 pr-2 pl-9">
					<CaseDiagnostics summary={summary} pin={pin} drops={drops} />
					<Attempts id={summary.id} row={row} />
				</div>
			</details>
			<Show when={total > 0}>
				<TriggerPanel {...firing} />
			</Show>
			<Show when={graders.length > 0}>
				<PopoverPanel id={popover}>
					<GraderTable graders={graders} />
				</PopoverPanel>
			</Show>
		</>
	);
}

function CaseMark({ severity }: { severity: Severity }) {
	switch (severity) {
		case SEVERITY_CRITICAL:
			return <Icon class={CRITICAL} label="Propagated Failure" />;
		case SEVERITY_UNRESOLVED:
			return <Icon class={UNRESOLVED} label="Unresolved Evidence" />;
		case SEVERITY_NONE:
			return <span class="icon-[lucide--chevron-right] group-open:rotate-90" />;
		case SEVERITY_LOST_MAJORITY:
		case SEVERITY_PASS_RATE_DROP:
			return <PassWarning lostMajority={severity === SEVERITY_LOST_MAJORITY} />;
	}
}

/** The mean cost of an attempt: the baseline, then the plugin, and then the change. */
function CostShift({ from, to }: { from: number | null; to: number | null }) {
	return to === null ? (
		<span />
	) : (
		<span class="flex items-baseline gap-1.5">
			{from === null ? null : (
				<span class="text-muted-foreground">
					{formatDollars(from)} {'→'}
				</span>
			)}
			{formatDollars(to)}
			{from === null ? null : (
				<span class={changeBadge(from - to)}>{formatDollarChange(to - from)}</span>
			)}
		</span>
	);
}

/** One cell for each attempt of a condition, colored by its score. */
function RunStrip({ runs }: { runs: readonly RunRecord[] }) {
	return (
		<span class="flex gap-px">
			{runs.map(run => (
				<RunCell run={run} />
			))}
		</span>
	);
}

/** A missing Plugin mean leaves the dot neutral. The Baseline still opens. */
function GraderDots({ id, graders }: { id: string; graders: readonly GraderComparison[] }) {
	return (
		<Show when={graders.length > 0} fallback={<span />}>
			<PopoverButton
				id={id}
				label="Compare Grader mean scores and pass rates"
				class="flex h-6 items-center gap-1 rounded-md border px-1.5 hover:bg-muted"
				trigger={graders.map(({ plugin }) => (
					<GraderDot mean={plugin?.mean} />
				))}
			/>
		</Show>
	);
}

/** Each Grader can gain partial credit while passing fewer Runs. */
function GraderTable({ graders }: { graders: readonly GraderComparison[] }) {
	return (
		<table class="text-right text-xs whitespace-nowrap tabular-nums">
			<caption class="sr-only">Grader mean scores and pass rates</caption>
			<thead class="text-muted-foreground">
				<tr class="*:pb-2 *:font-medium">
					<th scope="col" class="text-left">
						Grader
					</th>
					<th scope="col" class="pl-3">
						Baseline
					</th>
					<th scope="col" class="pl-3">
						Plugin
					</th>
					<th scope="col" class="pl-3" title="Plugin minus Baseline">
						Observed Gain
					</th>
				</tr>
			</thead>
			{graders.map(({ id, baseline, plugin, meanChange, passRateChange }) => (
				<tbody class="border-t">
					<tr>
						<th scope="rowgroup" colspan={4} class="pt-2 pb-1 text-left font-medium">
							<span class="flex items-center gap-1.5">
								<GraderDot mean={plugin?.mean} />
								<code class="max-w-64 wrap-anywhere whitespace-normal">{id}</code>
							</span>
						</th>
					</tr>
					<tr class="h-6">
						<th scope="row" class="text-left font-normal">
							Mean Score
						</th>
						<td class="text-muted-foreground">
							{typeof baseline === 'undefined' ? '-' : formatRate(baseline.mean)}
						</td>
						<td>{typeof plugin === 'undefined' ? '-' : formatRate(plugin.mean)}</td>
						<GainCell delta={meanChange} />
					</tr>
					<tr class="h-6 *:pb-2">
						<th scope="row" class="text-left font-normal">
							Pass Rate
						</th>
						<td class="text-muted-foreground">{formatPassCount(baseline)}</td>
						<td>{formatPassCount(plugin)}</td>
						<GainCell delta={passRateChange} />
					</tr>
				</tbody>
			))}
		</table>
	);
}

function GraderDot({ mean }: { mean: number | undefined }) {
	const fill = typeof mean === 'undefined' ? 'bg-muted' : scoreFill(mean);
	return <span class={cn('size-2.5 shrink-0 rounded-full', fill)} />;
}

function GainCell({ delta }: { delta: number | undefined }) {
	return (
		<td class="pl-3">
			{typeof delta === 'undefined' ? '-' : <Change delta={delta} format={formatGain} />}
		</td>
	);
}

interface CaseLineProps {
	readonly row: CaseRow;
	readonly report: Report;
	readonly drops: readonly PassDrop[];
	readonly severity: Severity;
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
		<dl class="grid w-lg max-w-full grid-cols-[5.5rem_max-content_1fr] gap-x-4 gap-y-3 text-sm">
			<dt class="font-medium">Runs</dt>
			<dd class={KEY_LIST}>
				<p class="col-span-2">
					Each cell matches the mark beside its attempt in the color of its score.
				</p>
				<p class="col-span-2">
					The upper strip is the baseline. The lower strip is the plugin.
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
					The line between them is green for a gain and red for a loss.
				</p>
			</dd>
			<dt class="font-medium">Cost</dt>
			<dd class={KEY_TEXT}>
				The mean cost of a completed attempt of the baseline, then of the plugin. The change
				is green when the plugin costs less and red when it costs more.
			</dd>
			<dt class="font-medium">Passed</dt>
			<dd class={KEY_TEXT}>
				{`The completed attempts that scored 100%, out of all completed attempts: the baseline, then the plugin. A hover shows the ${formatRate(confidence)} interval of the pass rate of the plugin.`}
			</dd>
			<dt class="font-medium">Case Warnings</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<Icon class={CRITICAL} label="Propagated Failure" />}>
					<strong>Propagated Failure.</strong> A Plugin Run failed a check that blocks the
					Invocation.
				</KeyMark>
				<KeyMark mark={<Icon class={UNRESOLVED} label="Unresolved Evidence" />}>
					<strong>Unresolved Evidence.</strong> No Plugin Run completed or an errored
					Plugin Run left a propagating check unresolved.
				</KeyMark>
				<KeyMark mark={<PassWarning lostMajority />}>
					<strong>Lost Majority.</strong> The reference passed more than half of its
					completed Runs. The Plugin passed half or fewer.
				</KeyMark>
				<KeyMark mark={<PassWarning lostMajority={false} />}>
					<strong>Pass Rate Drop.</strong> The Plugin passed a smaller share of completed
					Runs.
				</KeyMark>
				<p class="col-span-2">
					Open the Case to see the counts and which comparisons fell. Pin means the
					matched Plugin Condition in the pinned report. Pass rate warnings describe
					observed rates.
				</p>
			</dd>
			<dt class="font-medium">Graders</dt>
			<dd class={KEY_TEXT}>
				One dot for each grader of the case in the color of its mean score with the plugin.
				Click to compare mean scores and pass rates. Only full credit counts as a pass. Each
				badge shows the Plugin value minus the Baseline value.
			</dd>
			<dt class="font-medium">Triggers</dt>
			<dd class={KEY_LIST}>
				<p class="col-span-2">
					The fraction counts expected firings across all runs. Unexpected firings appear
					separately. Click to see each trigger.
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
					Open Trigger Details in the Case for mean scores when each Trigger fired or was
					skipped. Errors are counted out of all finished Plugin Runs. Trigger fractions
					count completed Plugin Runs.
				</p>
			</dd>
			<dt class="font-medium">Flags</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<span class={cn(FLAG.SATURATED.icon, 'text-caution')} />}>
					{FLAG.SATURATED.label}
				</KeyMark>
			</dd>
			<dt class="font-medium">Generation</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<span class={cn(GENERATION.reused.icon, GENERATION.reused.tone)} />}>
					The condition reused its stored attempts.
				</KeyMark>
				<KeyMark mark={<span class={cn(GENERATION.rerun.icon, GENERATION.rerun.tone)} />}>
					The condition ran its attempts again. A hover says why.
				</KeyMark>
			</dd>
			<dt class="font-medium">Cached</dt>
			<dd class={KEY_LIST}>
				<KeyMark mark={<span class={CACHED.session.icon} />}>
					The session came from an earlier invocation.
				</KeyMark>
				<KeyMark mark={<span class={CACHED.grade.icon} />}>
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
