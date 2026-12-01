import { ROLES, triggerName, type CaseSummary, type Report, type RunRecord } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { DOT, Shift } from '#html/client/ui/charts.tsx';
import {
	armLabel,
	COMPARED,
	formatRate,
	roleTitle,
	SCORE_SCALE,
	scoreFill,
} from '#html/client/ui/format.ts';
import { OUTCOME } from '#html/client/ui/marks.ts';
import { PopoverButton, PopoverPanel } from '#html/client/ui/popover.tsx';

import { Attempts } from './attempts.tsx';
import { CACHED, Cell, CELL, FLAG, FlagIcon, RunCell, TriggerBadge } from './marks.tsx';
import { rowsOf, type CaseRow } from './runs.ts';

const LEGEND = 'legend-cases';

/**
 * Every case of the report, grouped by role, one line each. A line opens into the attempts of the
 * case. The header and every line are subgrids of one grid, so that each column fits its widest
 * cell and the triggers take the rest of the width.
 */
export function CaseList({ report, compared }: { report: Report; compared: boolean }) {
	const rows = rowsOf(report);
	const byRole = Map.groupBy(rows, ({ summary }) => summary.role);
	const graders = columnsOf(rows.flatMap(({ summary }) => summary.plugin.graders));
	const template = `repeat(${graders.length + 5}, max-content) minmax(max-content, 1fr)`;
	return (
		<div class="overflow-x-auto text-sm">
			<div class="grid min-w-max gap-x-6" style={{ 'grid-template-columns': template }}>
				<div class="col-span-full grid h-10 grid-cols-subgrid items-center border-b px-4 text-xs whitespace-nowrap text-muted-foreground">
					<span />
					<span>Case</span>
					<span>{compared ? COMPARED : armLabel('plugin')}</span>
					<span>Runs</span>
					<span class="text-right">Passed</span>
					{graders.map(id => (
						<span class="font-mono" title={`The mean score of the grader ${id}.`}>
							{id}
						</span>
					))}
					<span>Triggers</span>
				</div>
				{ROLES.map(role => {
					const members = byRole.get(role) ?? [];
					return members.length === 0 ? null : (
						<details
							open
							class="group/role col-span-full grid grid-cols-subgrid details-content:col-span-full details-content:grid details-content:grid-cols-subgrid"
						>
							<summary class="col-span-full flex h-9 cursor-pointer list-none items-center gap-2 border-b bg-muted/40 px-4 text-xs text-muted-foreground select-none hover:bg-muted/60">
								<span class="flex w-4">
									<span class="icon-[lucide--chevron-right] group-open/role:hidden" />
									<span class="hidden icon-[lucide--chevron-down] group-open/role:inline-block" />
								</span>
								<span class="font-semibold text-foreground">{roleTitle(role)}</span>
								<span>{members.length}</span>
							</summary>
							{members.map(row => (
								<CaseLine row={row} graders={graders} />
							))}
						</details>
					);
				})}
			</div>
		</div>
	);
}

function CaseLine({ row, graders }: CaseLineProps) {
	const { summary, control, runs } = row;
	const { plugin, flags, triggers } = summary;
	const { runs: total, passes, interval, mean } = plugin.summary;
	const treatmentMeans = meansOf(plugin.graders);
	const controlMeans = meansOf(control?.arm.graders ?? []);
	return (
		<details class="group col-span-full grid grid-cols-subgrid border-b details-content:col-span-full">
			<summary class="col-span-full grid h-12 cursor-pointer list-none grid-cols-subgrid items-center px-4 whitespace-nowrap hover:bg-muted/40">
				<span class="flex w-4 text-muted-foreground">
					<span class="icon-[lucide--chevron-right] group-open:hidden" />
					<span class="hidden icon-[lucide--chevron-down] group-open:inline-block" />
				</span>
				<span class="flex items-center gap-2">
					<span class="font-mono">{summary.id}</span>
					{flags.map(flag => (
						<FlagIcon flag={flag} />
					))}
				</span>
				<Shift from={control?.arm.summary.mean} to={mean} change />
				<span class="flex flex-col gap-0.5">
					{typeof control === 'undefined' ? null : <RunStrip runs={control.runs} />}
					<RunStrip runs={runs} />
				</span>
				<span
					class="text-right"
					title={
						typeof interval === 'undefined'
							? ''
							: `The pass rate lies between ${formatRate(interval.lower)} and ${formatRate(interval.upper)} with 95% confidence.`
					}
				>
					{total === 0 ? null : `${passes}/${total}`}
				</span>
				{graders.map(id => (
					<GraderMean
						id={id}
						treatment={treatmentMeans.get(id)}
						control={controlMeans.get(id)}
					/>
				))}
				{total === 0 ? <span /> : <TriggerCounts triggers={triggers} total={total} />}
			</summary>
			<div class="border-t bg-muted/20 py-1 pr-4 pl-14">
				<Attempts id={summary.id} row={row} graders={columnsOf(plugin.graders)} />
			</div>
		</details>
	);
}

/** How often each trigger fired across the completed runs of the treatment. */
function TriggerCounts({ triggers, total }: { triggers: CaseSummary['triggers']; total: number }) {
	const badges = [
		...triggers.expected.map(trigger => ({
			trigger,
			state: countState(trigger.fired, total),
			after: '.',
		})),
		...triggers.unexpected.map(trigger => ({
			trigger,
			state: 'unexpected' as const,
			after: ' without being expected.',
		})),
	];
	return (
		<span class="flex gap-2">
			{badges.map(({ trigger, state, after }) => (
				<TriggerBadge
					state={state}
					title={`${triggerName(trigger)} fired in ${trigger.fired} of ${total} runs${after}`}
				>
					{trigger.name}
					<span class="font-normal">
						{trigger.fired}/{total}
					</span>
				</TriggerBadge>
			))}
		</span>
	);
}

/** How an expected trigger fared across the runs: in every one, in some, or in none. */
function countState(fired: number, total: number) {
	if (fired === total) return 'fired' as const;
	return fired === 0 ? ('silent' as const) : ('partial' as const);
}

/** The mean score of each grader, by its ID. */
function meansOf(graders: CaseSummary['plugin']['graders']) {
	return new Map(graders.map(({ id, summary }) => [id, summary.mean]));
}

/** One cell for each attempt of an arm, colored by its score. */
function RunStrip({ runs }: { runs: readonly RunRecord[] }) {
	return (
		<span class="flex gap-0.5">
			{runs.map(run => (
				<RunCell run={run} />
			))}
		</span>
	);
}

/** The mean score of a grader: the control, then the treatment, which a dot colors by its score. */
function GraderMean({ id, treatment, control }: GraderMeanProps) {
	return typeof treatment === 'undefined' ? (
		<span />
	) : (
		<span
			class="flex items-center gap-1.5"
			title={
				typeof control === 'undefined'
					? `The grader ${id} scores the treatment ${formatRate(treatment)}.`
					: `The grader ${id} scores the control ${formatRate(control)} and the treatment ${formatRate(treatment)}.`
			}
		>
			<span class={`size-2.5 shrink-0 rounded-full ${scoreFill(treatment)}`} />
			{typeof control === 'undefined' ? null : (
				<span class="text-muted-foreground">{formatRate(control)} →</span>
			)}
			{formatRate(treatment)}
		</span>
	);
}

/**
 * The grader IDs that get a column of their own, in order. A single grader gets none, since the
 * score of a run already is its score.
 */
function columnsOf(graders: readonly { id: string }[]) {
	const ids = [...new Set(graders.map(({ id }) => id))];
	return ids.length > 1 ? ids : [];
}

/** The colors of the score cells, then the trigger of the legend of every mark of the list. */
export function CaseLegend() {
	return (
		<span class="flex items-center gap-3 text-xs text-muted-foreground">
			{SCORE_SCALE.map(({ label, fill }) => (
				<span class="flex items-center gap-1.5">
					<span class={`size-2.5 rounded-[3px] ${fill}`} />
					{label}
				</span>
			))}
			<PopoverButton
				id={LEGEND}
				label="Open the legend of the cases."
				class="flex h-7 items-center gap-1.5 rounded-md border px-2 text-foreground hover:bg-muted"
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
export function CaseLegendPanel({ compared }: { compared: boolean }) {
	return (
		<PopoverPanel id={LEGEND}>
			<CaseKey compared={compared} />
		</PopoverPanel>
	);
}

/** What every mark of the case list means. */
function CaseKey({ compared }: { compared: boolean }) {
	return (
		<dl class="grid w-[30rem] grid-cols-[5.5rem_1fr] gap-x-4 gap-y-3 text-sm whitespace-normal">
			<dt class="font-medium">Runs</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				<p>Each cell is one attempt in the color of its score.</p>
				{compared ? (
					<p>The upper strip is the control. The lower strip is the treatment.</p>
				) : null}
				<KeyMark mark={<Cell fill={CELL.interrupted} />}>
					A stop cut the attempt off.
				</KeyMark>
				<KeyMark mark={<Cell fill={CELL.errored} />}>The session errored.</KeyMark>
			</dd>
			<dt class="font-medium">Score</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				<KeyMark
					mark={
						<span class={`${OUTCOME.interrupted.icon} ${OUTCOME.interrupted.text}`} />
					}
				>
					A stop cut the attempt off.
				</KeyMark>
				<KeyMark mark={<span class={`${OUTCOME.errored.icon} ${OUTCOME.errored.text}`} />}>
					The session errored.
				</KeyMark>
			</dd>
			<dt class="font-medium">Means</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				{compared ? (
					<KeyMark mark={<span class={DOT.reference} />}>
						The mean of the control.
					</KeyMark>
				) : null}
				<KeyMark mark={<span class={DOT.subject} />}>The mean of the treatment.</KeyMark>
				{compared ? (
					<p>The line between them is green for a gain and red for a loss.</p>
				) : null}
			</dd>
			<dt class="font-medium">Passed</dt>
			<dd class="text-muted-foreground">
				The completed runs of the treatment that passed out of all its completed runs. A
				hover shows the 95% interval of the pass rate.
			</dd>
			<dt class="font-medium">Graders</dt>
			<dd class="text-muted-foreground">
				{compared
					? 'The mean score of each grader in the control and then in the treatment. The dot takes the color of the treatment score.'
					: 'The mean score of each grader. The dot takes the color of the score.'}
			</dd>
			<dt class="font-medium">Triggers</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				<KeyMark mark={<TriggerBadge state="fired">5/5</TriggerBadge>}>
					Fired in every run.
				</KeyMark>
				<KeyMark mark={<TriggerBadge state="partial">3/5</TriggerBadge>}>
					Fired in some of the runs.
				</KeyMark>
				<KeyMark mark={<TriggerBadge state="silent" />}>
					Expected in the run but did not fire.
				</KeyMark>
				<KeyMark mark={<TriggerBadge state="unexpected" />}>
					Fired without being expected.
				</KeyMark>
			</dd>
			<dt class="font-medium">Flags</dt>
			<dd class="text-muted-foreground">
				<KeyMark mark={<span class={`${FLAG.SATURATED.icon} text-caution`} />}>
					{FLAG.SATURATED.label}
				</KeyMark>
			</dd>
			<dt class="font-medium">Cached</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				<KeyMark mark={<span class={CACHED.session.icon} />}>
					The session came from an earlier invocation.
				</KeyMark>
				<KeyMark mark={<span class={CACHED.grades.icon} />}>
					The grades came from an earlier invocation.
				</KeyMark>
			</dd>
		</dl>
	);
}

/** A mark of the legend in a column of its own, then what it means. */
function KeyMark({ mark, children }: { mark: JSX.Element; children: JSX.Element }) {
	return (
		<span class="flex items-center gap-2">
			<span class="flex w-11 shrink-0">{mark}</span>
			{children}
		</span>
	);
}

interface CaseLineProps {
	readonly row: CaseRow;
	/** The grader columns of the list. */
	readonly graders: readonly string[];
}

interface GraderMeanProps {
	readonly id: string;
	readonly treatment: number | undefined;
	/** The mean of the control arm; absent without one. */
	readonly control: number | undefined;
}
