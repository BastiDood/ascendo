import { formatChange, formatCount, formatRate, percentChangeSign } from '@ascendo/format';
import {
	conditionLabel,
	roleTitle,
	type Mode,
	type Report,
	type RoleVerdict,
	type SizedVerdict,
	type WaveStop,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { changeText, Shift } from '@ascendo/ui/charts.tsx';
import { IntervalAxis, IntervalPlot, type Domain } from '@ascendo/ui/interval.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { TONE_CAUTION, TONE_NEUTRAL, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { ComparisonLabel } from '#render/page/ui/comparison.tsx';
import { COMPARED, PINNED_TO_CURRENT } from '#render/page/ui/labels.ts';
import { sharedStarts } from '#render/page/ui/starts.ts';

import { domainOf } from './domain.ts';
import { IntervalKey } from './key.tsx';

/** One comparison: what it compares and a verdict for each role. The verdicts go from the targets to the canaries. */
interface ComparisonGroup {
	/** Unique on the page, so that the popovers of its verdicts have unique IDs. */
	readonly key: string;
	/** The question that the comparison answers. */
	readonly title: string;
	/** Where the comparison happens: within this run, or in one condition across the pin. */
	readonly scope: string;
	/** The reference, then what it compares with the reference. */
	readonly compares: string;
	/** Only the verdicts of this run carry the stop of the waves; a comparison with the pin drives none. */
	readonly verdicts: readonly SizedVerdict[];
}

/**
 * Every comparison of the report that has a verdict, the reference first in each. Within this run, the
 * baseline against the plugin shows what the plugin adds. Against the pin, the baseline shows what
 * changed without the plugin. The plugin shows what changed with it, which decides the exit code.
 */
export function groupsOf({ verdicts, pin }: Report) {
	const groups: ComparisonGroup[] = [
		{
			key: 'effect',
			title: 'Plugin Effect',
			scope: 'This Run',
			compares: COMPARED,
			verdicts,
		},
	];
	if (typeof pin !== 'undefined') {
		groups.push(
			{
				key: 'pin-baseline',
				title: 'Change without the Plugin',
				scope: conditionLabel('baseline'),
				compares: PINNED_TO_CURRENT,
				verdicts: pin.baseline,
			},
			{
				key: 'pin-plugin',
				title: 'Change with the Plugin',
				scope: conditionLabel('plugin'),
				compares: PINNED_TO_CURRENT,
				verdicts: pin.plugin,
			},
		);
	}

	// Each list of verdicts already runs from the targets to the canaries.
	return groups.filter(({ verdicts }) => verdicts.length > 0);
}

/**
 * Each comparison under a header of its own, then one line for each role, all on one shared axis. The
 * header carries the comparison, so that a line only names its role.
 */
export function VerdictTable({
	groups,
	mode,
	power,
	confidence,
}: {
	groups: readonly ComparisonGroup[];
	mode: Mode;
	/** The power of every `detectable` of the report. */
	power: number;
	/** The confidence of every interval of the report. */
	confidence: number;
}) {
	const domain = domainOfGroups(groups);
	const showMean = groups.some(({ verdicts }) =>
		verdicts.some(({ subjectMean }) => typeof subjectMean === 'number'),
	);
	return (
		<div class="overflow-x-auto">
			<table class="w-full text-xs whitespace-nowrap [&_tr>*:first-child]:pl-3 [&_tr>*:last-child]:pr-3">
				<caption class="caption-bottom pt-1.5">
					<IntervalKey confidence={confidence} />
				</caption>
				<thead class="text-left text-xs text-muted-foreground">
					<tr class="align-bottom">
						<th class={HEAD}>Role</th>
						<th
							class={cn(HEAD, 'text-right')}
							title="The verdict counts these cases out of every case of the role."
						>
							Cases
						</th>
						<Show when={showMean}>
							<th class={HEAD}>Mean Score</th>
						</Show>
						<th class="w-full px-14 pb-1 font-normal">
							<span class="flex min-w-64 flex-col">
								<span class="text-center font-medium">Change in Mean Score</span>
								<IntervalAxis domain={domain} />
							</span>
						</th>
						<th class="pb-1 font-medium">Verdict</th>
					</tr>
				</thead>
				<For each={groups}>
					{({ key, title, scope, compares, verdicts }) => (
						<tbody>
							<tr class="h-7 border-y bg-muted/40">
								<th
									scope="rowgroup"
									aria-label={`${title}. ${scope}: ${compares}.`}
									colspan={4 + Number(showMean)}
									class="text-left text-xs font-normal text-muted-foreground"
								>
									<ComparisonLabel
										title={title}
										scope={scope}
										compares={compares}
									/>
								</th>
							</tr>
							<For each={verdicts}>
								{verdict => (
									<tr class="border-b border-border/50 last:border-0">
										<td class="pr-3 font-medium *:align-middle">
											<RoleLabel role={verdict.role}>
												{roleTitle(verdict.role)}
											</RoleLabel>
										</td>
										<VerdictCells
											id={`${key}-${verdict.role}`}
											title={`${roleTitle(verdict.role)}, ${title}`}
											verdict={verdict}
											showMean={showMean}
											domain={domain}
											mode={mode}
											power={power}
											confidence={confidence}
										/>
									</tr>
								)}
							</For>
						</tbody>
					)}
				</For>
			</table>
		</div>
	);
}

/** The axis of the table. Every bound and every floor of its verdicts decide it. */
function domainOfGroups(groups: readonly ComparisonGroup[]) {
	return domainOf(
		groups.flatMap(({ verdicts }) =>
			verdicts.flatMap(({ interval, margin }) =>
				typeof interval === 'undefined'
					? [-margin]
					: [-margin, interval.lower, interval.upper],
			),
		),
	);
}

/** The cells of a line after the ones that name it. */
function VerdictCells({
	id,
	title,
	verdict,
	showMean,
	domain,
	mode,
	power,
	confidence,
}: CellsProps) {
	const { cases, excluded, referenceMean, subjectMean, margin, interval, estimate } = verdict;
	return (
		<>
			<td class="pr-3 text-right tabular-nums">
				{cases}
				<span class="text-muted-foreground">/{cases + excluded.length}</span>
			</td>
			<Show when={showMean}>
				<td class="pr-3">
					<Shift from={referenceMean} to={subjectMean} />
				</td>
			</Show>
			<td class="px-14">
				<IntervalPlot
					domain={domain}
					floor={-margin}
					interval={interval}
					estimate={estimate}
					fill={VERDICT_TONE[verdict.verdict].fill}
					confidence={confidence}
				/>
			</td>
			<td>
				<Popover
					id={`verdict-${id}`}
					label={`Explain the verdict for the ${title.toLowerCase()}.`}
					class={VERDICT_TONE[verdict.verdict].mark}
					trigger={verdict.verdict}
				>
					<VerdictCard verdict={verdict} mode={mode} power={power} />
				</Popover>
			</td>
		</>
	);
}

/** What the verdict tested beyond what its line shows and how many runs the waves gave the role. */
function VerdictCard({ verdict, mode, power }: Pick<CellsProps, 'verdict' | 'mode' | 'power'>) {
	const { cases, test, margin, excluded, detectable, waves } = verdict;
	const needed =
		typeof waves === 'undefined' || !('needed' in waves) || typeof waves.needed === 'undefined'
			? null
			: { runs: waves.runs, needed: waves.needed };
	return (
		<div class="flex flex-col gap-3 text-xs">
			<div class={cn(POPOVER_TITLE, 'mb-0 flex items-center justify-between gap-6')}>
				<span title={testText(test)}>{testName(test)}</span>
				<Show when={waves} keyed>
					{waves => {
						const { label, title, tone, icon } = stopOf(mode, waves);
						return (
							<Badge class={tone} icon={icon} title={title}>
								{label}
							</Badge>
						);
					}}
				</Show>
			</div>
			<div class="flex flex-wrap gap-1.5">
				<Pill kind="Floor" tone="neutral">
					<ChangeValue delta={-margin} />
				</Pill>
				<Show
					when={typeof detectable === 'undefined' ? null : { effect: detectable }}
					keyed
				>
					{({ effect }) => (
						<Pill
							kind="Estimated Detectable Effect"
							tone="neutral"
							title={`From the floor at ${formatRate(power)} power.`}
						>
							<ChangeValue delta={effect} />
						</Pill>
					)}
				</Show>
				<Show when={needed === null && waves} keyed>
					{({ runs }) => (
						<Pill kind="Runs per Case" tone="neutral">
							<span class="font-semibold">{formatCount(runs)}</span>
						</Pill>
					)}
				</Show>
			</div>
			<div class="grid grid-cols-[auto_minmax(6rem,1fr)_auto] items-center gap-x-3 gap-y-2 empty:hidden">
				<Show when={needed} keyed>
					{({ runs, needed }) => (
						<Meter
							label="Runs to Target"
							title={`Each case ran ${formatCount(runs)} times per condition. About ${formatCount(needed)} would reach the precision target.`}
							value={runs}
							total={needed}
							fill="bg-muted-foreground"
						/>
					)}
				</Show>
				<Show when={sharedStarts(verdict)} keyed>
					{({ starts, state, title }) => (
						<Meter
							label="Distinct Starts"
							title={title}
							value={starts}
							total={cases}
							fill={startsFill(state)}
						/>
					)}
				</Show>
			</div>
			<Show when={excluded.length > 0}>
				<div class="flex flex-wrap gap-1.5">
					<For each={excluded}>
						{id => (
							<Pill
								kind="Excluded"
								tone="caution"
								title="The case has no completed run on both sides."
							>
								<span class="font-mono font-semibold">{id}</span>
							</Pill>
						)}
					</For>
				</div>
			</Show>
		</div>
	);
}

/** A change within a pill in the color that its badge would have. */
function ChangeValue({ delta }: { delta: number }) {
	return (
		<span class={cn('font-semibold', changeText(percentChangeSign(delta)))}>
			{formatChange(delta)}
		</span>
	);
}

/** Green starts allow the precision target. Amber starts rule it out. */
function startsFill(state: 'enough' | 'short' | 'unknown') {
	switch (state) {
		case 'enough':
			return 'bg-gain';
		case 'short':
			return 'bg-caution';
		case 'unknown':
			return 'bg-muted-foreground';
	}
}

interface MeterProps {
	readonly label: string;
	readonly title: string;
	readonly value: number;
	readonly total: number;
	/** The color of the bar, such as `bg-gain`. */
	readonly fill: string;
}

/** Progress toward a total. A fuller bar is always better. It spans a grid with three columns. */
function Meter({ label, title, value, total, fill }: MeterProps) {
	return (
		<div class="col-span-full grid grid-cols-subgrid items-center" title={title}>
			<span class="text-muted-foreground">{label}</span>
			<span aria-hidden="true" class="h-1.5 overflow-hidden rounded-full bg-muted">
				<span
					class={cn('block h-full rounded-full', fill)}
					style={{ width: formatRate(value / total) }}
				/>
			</span>
			<span class="text-right font-semibold tabular-nums">
				{formatCount(value)}
				<span class="font-normal text-muted-foreground">/{formatCount(total)}</span>
			</span>
		</div>
	);
}

/**
 * Why the waves stopped adding runs to the role. `lite` stops at the first wave, which a `full` run
 * continues.
 */
function stopOf(mode: Mode, { reason }: WaveStop) {
	switch (reason) {
		case 'reached':
			return {
				label: 'Target Reached',
				title: 'The role reached the precision target.',
				tone: TONE_POSITIVE,
				icon: 'icon-[lucide--circle-check]',
			};
		case 'fell-short':
			return {
				label: 'Target Missed',
				title: 'The planned runs missed the precision target.',
				tone: TONE_CAUTION,
				icon: 'icon-[lucide--circle-alert]',
			};
		case 'max-runs':
			return mode === 'lite'
				? {
						label: 'First Wave Only',
						title: 'A `full` run adds the runs that the role needs.',
						tone: TONE_NEUTRAL,
						icon: 'icon-[lucide--circle-pause]',
					}
				: {
						label: 'Run Limit Reached',
						title: 'The role needs more runs than `maxRuns` allows.',
						tone: TONE_CAUTION,
						icon: 'icon-[lucide--circle-alert]',
					};
		case 'needs-cases':
			return {
				label: 'Needs More Starts',
				title: 'More runs cannot reach the target. Add cases with distinct starting points.',
				tone: TONE_CAUTION,
				icon: 'icon-[lucide--git-fork]',
			};
	}
}

function testName(test: RoleVerdict['test']) {
	switch (test) {
		case 'superiority':
			return 'Superiority';
		case 'non-inferiority':
			return 'Non-Inferiority';
		case 'non-regression':
			return 'Non-Regression';
	}
}

/** What the test asks of the interval. The pill of the floor gives the number. */
function testText(test: RoleVerdict['test']) {
	switch (test) {
		case 'superiority':
			return 'The plugin improves on the baseline only when the whole interval lies above the floor.';
		case 'non-inferiority':
			return 'The plugin holds when the whole interval lies above the floor. It is then at most as much worse than the baseline as the floor allows.';
		case 'non-regression':
			return `The current run holds when the whole interval lies above the floor. It improves on the pin when the whole interval lies above ${formatChange(0)}.`;
	}
}

const HEAD = 'pr-3 pb-1 font-medium';

interface CellsProps {
	readonly showMean: boolean;
	/** Unique on the page. */
	readonly id: string;
	/** What the line compares, such as `Baseline Targets`. */
	readonly title: string;
	readonly verdict: SizedVerdict;
	readonly domain: Domain;
	readonly mode: Mode;
	readonly power: number;
	readonly confidence: number;
}

/** The folded section pairs each Role with its Verdict. */
export function VerdictBadges({ verdicts }: { verdicts: readonly RoleVerdict[] }) {
	return (
		<For each={verdicts}>
			{({ role, verdict }) => (
				<Pill tone="neutral" kind={<RoleLabel role={role}>{roleTitle(role)}</RoleLabel>}>
					<span class={cn('font-semibold tracking-wide', VERDICT_TONE[verdict].fill)}>
						{verdict}
					</span>
				</Pill>
			)}
		</For>
	);
}
