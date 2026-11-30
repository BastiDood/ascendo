import { ROLES, triggerName, type CaseSummary, type Report, type RunRecord } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { Shift } from '#html/client/ui/charts.tsx';
import { formatRate, scoreFill, TONE } from '#html/client/ui/format.ts';
import { Icon } from '#html/client/ui/icon.tsx';
import { Popover } from '#html/client/ui/popover.tsx';

import { Attempts, CACHED } from './attempts.tsx';
import { attemptLabel, rowsOf, type CaseRow } from './runs.ts';

const SWATCHES = [
	{ label: 'Pass', fill: 'bg-score-pass' },
	{ label: 'At Least 75%', fill: 'bg-score-high' },
	{ label: 'At Least 50%', fill: 'bg-score-mid' },
	{ label: 'Partial', fill: 'bg-score-low' },
	{ label: 'Fail', fill: 'bg-score-fail' },
];

const HATCHED =
	'bg-[repeating-linear-gradient(45deg,var(--color-muted-foreground)_0_2px,transparent_2px_4px)]';
const ERRORED = 'bg-muted ring-2 ring-score-fail ring-inset';

/**
 * Every case of the report, grouped by role, one line each. A line opens into the attempts of the
 * case. The header and every line are subgrids of one
 * grid, so that each column fits its widest cell and the triggers take the rest of the width.
 */
export function CaseList({ report }: { report: Report }) {
	const rows = rowsOf(report);
	const graders = [
		...new Set(rows.flatMap(({ summary }) => summary.plugin.graders.map(({ id }) => id))),
	];
	const compared = report.mode === 'full';
	const template = `repeat(${graders.length + 5}, max-content) minmax(max-content, 1fr)`;
	return (
		<div class="overflow-x-auto text-sm">
			<div class="grid min-w-max gap-x-6" style={{ 'grid-template-columns': template }}>
				<div class="col-span-full grid h-10 grid-cols-subgrid items-center border-b px-4 text-xs whitespace-nowrap text-muted-foreground">
					<span />
					<span>Case</span>
					<span>{compared ? 'Control → Treatment' : 'Treatment'}</span>
					<span>Runs</span>
					<span
						class="text-right"
						title="The runs of the treatment that passed out of all of them."
					>
						Passed
					</span>
					{graders.map(id => (
						<span class="font-mono" title={`The mean score of the grader ${id}.`}>
							{id}
						</span>
					))}
					<span>Triggers</span>
				</div>
				{ROLES.map(role => {
					const members = rows.filter(({ summary }) => summary.role === role);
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
								<span class="font-semibold text-foreground">
									{role === 'target' ? 'Targets' : 'Canaries'}
								</span>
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

/** The colors of the score cells, then a legend of every mark of the list on request. */
export function CaseLegend({ compared }: { compared: boolean }) {
	return (
		<span class="flex items-center gap-3 text-xs text-muted-foreground">
			{SWATCHES.map(({ label, fill }) => (
				<span class="flex items-center gap-1.5">
					<span class={`size-2.5 rounded-[3px] ${fill}`} />
					{label}
				</span>
			))}
			<Popover
				id="legend-cases"
				label="Open the legend of the cases."
				class="flex h-7 items-center gap-1.5 rounded-md border px-2 text-foreground hover:bg-muted"
				trigger={
					<>
						<span class="icon-[lucide--info]" />
						Legend
					</>
				}
			>
				<CaseKey compared={compared} />
			</Popover>
		</span>
	);
}

interface CaseLineProps {
	readonly row: CaseRow;
	readonly graders: readonly string[];
}

function CaseLine({ row, graders }: CaseLineProps) {
	const { summary, comparison, runs, expected } = row;
	const { plugin, flags, triggers } = summary;
	const { runs: total, passes, interval, mean } = plugin.summary;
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
				<Shift from={comparison?.baseline.summary.mean} to={mean} change />
				<span class="flex flex-col gap-0.5">
					{typeof comparison === 'undefined' ? null : <RunStrip runs={runs.baseline} />}
					<RunStrip runs={runs.plugin} />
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
					<GraderMean id={id} treatment={plugin} control={comparison?.baseline} />
				))}
				<span class="flex gap-2">
					{triggers.expected.map(trigger => (
						<span
							class={`${trigger.fired === total ? TONE.positive : TONE.caution} font-mono`}
							title={`${triggerName(trigger)} fired in ${trigger.fired} of ${total} runs.`}
						>
							<span class="icon-[lucide--zap]" />
							{trigger.name}
							<span class="opacity-75">
								{trigger.fired}/{total}
							</span>
						</span>
					))}
					{triggers.unexpected.map(trigger => (
						<span
							class={`${TONE.negative} font-mono`}
							title={`${triggerName(trigger)} fired in ${trigger.fired} of ${total} runs without being expected.`}
						>
							<span class="icon-[lucide--triangle-alert]" />
							{trigger.name}
							<span class="opacity-75">
								{trigger.fired}/{total}
							</span>
						</span>
					))}
				</span>
			</summary>
			<div class="border-t bg-muted/20 py-1 pr-4 pl-14">
				<Attempts id={summary.id} runs={runs} graders={graders} expected={expected} />
			</div>
		</details>
	);
}

interface GraderMeanProps {
	readonly id: string;
	readonly treatment: CaseSummary['plugin'];
	/** The control arm; absent without one. */
	readonly control: CaseSummary['plugin'] | undefined;
}

/** The mean score of a grader: the control, then the treatment, which a dot colors by its score. */
function GraderMean({ id, treatment: subject, control: reference }: GraderMeanProps) {
	const treatment = meanOf(subject, id);
	const control = meanOf(reference, id);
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

/** A flag of a case as an icon; its meaning shows on hover and in the legend. The trigger badges already show a missed trigger. */
function FlagIcon({ flag }: { flag: CaseSummary['flags'][number] }) {
	switch (flag) {
		case 'MISSED':
			return null;
		case 'SATURATED':
			return (
				<span class="text-amber-600 dark:text-amber-400">
					<Icon
						class="icon-[lucide--gauge]"
						label="The control already scores at least 90%. The plugin has little room to gain."
					/>
				</span>
			);
	}
}

/** One cell for each attempt of an arm, colored by its score. */
function RunStrip({ runs }: { runs: readonly RunRecord[] }) {
	return (
		<span class="flex gap-0.5">
			{runs.map(run => (
				<span
					class={`block size-3 rounded-[3px] ${cellFill(run)}`}
					title={cellTitle(run)}
				/>
			))}
		</span>
	);
}

function cellTitle(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return `A stop cut ${attemptLabel(run)} off.`;
		case 'errored':
			return `${attemptLabel(run)} errored.`;
		case 'completed':
			return `${attemptLabel(run)} scored ${formatRate(run.score)}.`;
	}
}

function cellFill(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return HATCHED;
		case 'errored':
			return ERRORED;
		case 'completed':
			return scoreFill(run.score);
	}
}

/** What every mark of the case list means. */
function CaseKey({ compared }: { compared: boolean }) {
	return (
		<dl class="grid w-120 grid-cols-[5.5rem_1fr] gap-x-4 gap-y-3 text-sm whitespace-normal">
			<dt class="font-medium">Runs</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				<p>Each cell is one attempt in the color of its score.</p>
				{compared ? (
					<p>The upper strip is the control. The lower strip is the treatment.</p>
				) : null}
				<KeyMark mark={<span class={`size-3 rounded-[3px] ${HATCHED}`} />}>
					A stop cut the attempt off.
				</KeyMark>
				<KeyMark mark={<span class={`size-3 rounded-[3px] ${ERRORED}`} />}>
					The session errored.
				</KeyMark>
			</dd>
			<dt class="font-medium">Passed</dt>
			<dd class="text-muted-foreground">
				The runs of the treatment that passed out of all of them. A hover shows the 95%
				interval of the pass rate.
			</dd>
			<dt class="font-medium">Graders</dt>
			<dd class="text-muted-foreground">
				{compared
					? 'The mean score of each grader in the control and then in the treatment. The dot takes the color of the treatment score.'
					: 'The mean score of each grader. The dot takes the color of the score.'}
			</dd>
			<dt class="font-medium">Triggers</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				<KeyMark
					mark={
						<span class={TONE.positive}>
							<span class="icon-[lucide--zap]" />
							5/5
						</span>
					}
				>
					Fired in every run.
				</KeyMark>
				<KeyMark
					mark={
						<span class={TONE.caution}>
							<span class="icon-[lucide--zap]" />
							3/5
						</span>
					}
				>
					Fired in some of the runs.
				</KeyMark>
				<KeyMark
					mark={
						<span class={TONE.caution}>
							<span class="icon-[lucide--zap-off]" />
						</span>
					}
				>
					Expected in the run but did not fire.
				</KeyMark>
				<KeyMark
					mark={
						<span class={TONE.negative}>
							<span class="icon-[lucide--triangle-alert]" />
						</span>
					}
				>
					Fired without being expected.
				</KeyMark>
			</dd>
			<dt class="font-medium">Flags</dt>
			<dd class="space-y-1.5 text-muted-foreground">
				<KeyMark
					mark={<span class="icon-[lucide--gauge] text-amber-600 dark:text-amber-400" />}
				>
					The control already scores at least 90%. The plugin has little room to gain.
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

/** The mean score that a grader gave an arm; absent when the grader never scored it. */
function meanOf(arm: CaseSummary['plugin'] | undefined, id: string) {
	const grader = arm?.graders.find(candidate => candidate.id === id);
	return grader?.summary.mean;
}
