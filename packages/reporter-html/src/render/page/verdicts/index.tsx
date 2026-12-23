import { formatChange, formatCount, formatRate } from '@ascendo/format';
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
import { Shift } from '@ascendo/ui/charts.tsx';
import { IntervalAxis, IntervalPlot, type Domain } from '@ascendo/ui/interval.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { TONE_CAUTION, TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { ComparisonLabel } from '#render/page/ui/comparison.tsx';
import { COMPARED, PINNED_TO_CURRENT } from '#render/page/ui/labels.ts';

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
	const showRoots = groups.some(({ verdicts }) =>
		verdicts.some(({ recordings }) => typeof recordings !== 'undefined'),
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
						<Show when={showRoots}>
							<th
								class={cn(HEAD, 'text-center')}
								title="Distinct first Recordings per Condition"
							>
								Roots
							</th>
						</Show>
						<Show when={showMean}>
							<th class={HEAD}>Mean Score</th>
						</Show>
						<th class="w-full px-10 pb-1 font-normal">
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
									colspan={4 + Number(showRoots) + Number(showMean)}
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
											showRoots={showRoots}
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
	showRoots,
	showMean,
	domain,
	mode,
	power,
	confidence,
}: CellsProps) {
	const { cases, excluded, recordings, referenceMean, subjectMean, margin, interval, estimate } =
		verdict;
	return (
		<>
			<td class="pr-3 text-right tabular-nums">
				{cases}
				<span class="text-muted-foreground">/{cases + excluded.length}</span>
			</td>
			<Show when={showRoots}>
				<td class="pr-3 text-center">
					<Show when={recordings} keyed>
						{({ roots, largest, cases: continued }) => (
							<Popover
								id={`recordings-${id}`}
								label={`Explain the ${roots} root recordings for the ${title.toLowerCase()}.`}
								class={cn(
									'w-full justify-center align-middle tabular-nums',
									largest > 1 ? TONE_CAUTION : TONE_NEUTRAL,
								)}
								trigger={
									<>
										<span class="icon-[lucide--git-fork]" />
										{roots}
									</>
								}
							>
								<div class="flex max-w-80 flex-wrap gap-1.5">
									<Pill kind="Continued Cases" tone="neutral">
										{continued}/{cases}
									</Pill>
									<Show when={largest > 1}>
										<Pill
											kind="Distinct Starts"
											tone="neutral"
											title="Each first Turn and each standalone Case counts once."
										>
											{cases - continued + roots}
										</Pill>
										<Pill
											kind="Most Cases Sharing a Turn"
											tone="caution"
											title={`${largest} of ${cases} Cases share a common ancestor Turn.`}
										>
											{largest}/{cases}
										</Pill>
										<Show when={largest === cases}>
											<p class="text-sm whitespace-normal">
												One shared start.{' '}
												{verdict.test === 'non-regression'
													? 'Independent starts must have matching cases in the pin.'
													: 'More runs reuse the same opening. Add independent starts.'}
											</p>
										</Show>
									</Show>
								</div>
							</Popover>
						)}
					</Show>
				</td>
			</Show>
			<Show when={showMean}>
				<td class="pr-3">
					<Shift from={referenceMean} to={subjectMean} />
				</td>
			</Show>
			<td class="px-10">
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
function VerdictCard({
	verdict: { test, margin, excluded, detectable, waves, recordings },
	mode,
	power,
}: Pick<CellsProps, 'verdict' | 'mode' | 'power'>) {
	let effect: string | undefined;
	if (typeof detectable === 'number') effect = formatChange(detectable);

	return (
		<div class="max-w-80 space-y-3 text-sm">
			<div class="flex flex-wrap gap-1.5">
				<Badge class={TONE_NEUTRAL}>{testName(test)}</Badge>
				<Badge class={TONE_NEUTRAL}>Floor {formatChange(-margin)}</Badge>
			</div>
			<p class="text-muted-foreground">{testText(test)}</p>
			<Show when={typeof effect !== 'undefined' || typeof waves !== 'undefined'}>
				<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
					<Show when={typeof effect !== 'undefined'}>
						<dt class="text-muted-foreground">Estimated Detectable Effect</dt>
						<dd>
							{effect} from the floor at {formatRate(power)} power
						</dd>
					</Show>
					<Show when={waves} keyed>
						{waves => (
							<>
								<dt class="text-muted-foreground">Runs</dt>
								<dd>
									{formatCount(waves.runs)} runs per case.{' '}
									<WaveStopText mode={mode} stop={waves} />
									<Show
										when={
											typeof recordings !== 'undefined' &&
											recordings.largest > 1
										}
									>
										{' '}
										Wave planning also checks the spread across individual
										cases.
									</Show>
								</dd>
							</>
						)}
					</Show>
				</dl>
			</Show>
			<Show when={excluded.length > 0}>
				<p class="flex flex-wrap items-center gap-1 text-muted-foreground">
					Excluded without a completed run on both sides
					<For each={excluded}>{id => <code class={TONE_CAUTION}>{id}</code>}</For>
				</p>
			</Show>
		</div>
	);
}

/**
 * Why the waves stopped adding runs to the role and the runs per case that the interval predicts
 * would reach the target. `lite` stops at the first wave, which a `full` run continues.
 */
function WaveStopText({ mode, stop }: { mode: Mode; stop: WaveStop }) {
	switch (stop.reason) {
		case 'reached':
			return 'Stopped because the role reached the target.';
		case 'fell-short':
			return typeof stop.needed === 'undefined'
				? 'The planned runs missed the precision target. Add Cases with distinct starting points.'
				: `The planned runs missed the precision target. About ${formatCount(stop.needed)} runs per case would reach it.`;
		case 'max-runs':
			return (
				<Show
					when={mode === 'lite'}
					fallback={
						<>
							Stopped because the role needs about {formatCount(stop.needed)} runs per
							case, more than <code>maxRuns</code> allows.
						</>
					}
				>
					Stopped after the first wave. About {formatCount(stop.needed)} runs per case
					would reach the target. A <code>full</code> run adds the runs that the role
					needs.
				</Show>
			);
		case 'needs-cases':
			return 'Stopped because more runs cannot reach the target. Add Cases with distinct starting points.';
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

/** What the test asks of the interval; the floor badge beside it gives the number. */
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
	readonly showRoots: boolean;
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
