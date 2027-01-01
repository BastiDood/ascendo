import { formatChange, formatPassRateChange, formatRate, percentChangeSign } from '@ascendo/format';
import {
	absoluteLabel,
	comparisonReason,
	policyLabel,
	absoluteEvidence,
	conditionLabel,
	CONDITIONS,
	isRepeated,
	type ComparisonDecision,
	type GraderComparison,
	type RunRecord,
	triggerName,
	type PluginReading,
	type ScoreDrop,
	type Finding as Requirement,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Change, changeText, MetricValues, RATE_GRID } from '@ascendo/ui/charts.tsx';
import { FACET_ROW } from '@ascendo/ui/facet.tsx';
import { DecisionBadge } from '@ascendo/ui/grader.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, PopoverButton, POPOVER_HEADING, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import {
	ELEVATED_CAUTION,
	ELEVATED_BADGE,
	UNRESOLVED,
	TONE_NEGATIVE,
	TONE_CAUTION,
	TONE_NEUTRAL,
} from '@ascendo/ui/tone.ts';
import { UNEXPECTED_TRIGGER_ICON, TriggerBadge } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { COMPARED, PINNED_TO_CURRENT } from '#render/page/ui/labels.ts';
import {
	DETAIL_TABLE,
	PILL_BUTTON,
	CRITICAL,
	OUTCOME_BLOCKED_ICON,
	OUTCOME_BLOCKED_TEXT,
	OUTCOME_ERRORED_ICON,
	OUTCOME_ERRORED_TEXT,
} from '#render/page/ui/marks.ts';

import { hasPluginGap } from './evidence-groups.ts';
import { EvidencePills } from './evidence.tsx';
import { Metric } from './graders.tsx';
import { changeSample, passSample, scoreSample, type MetricSample } from './metrics.ts';
import type { CaseRow } from './runs.ts';

const CRITICAL_RANK = 0;
const ELEVATED_RANK = 1;
const WARNING_RANK = 2;
export const UNFLAGGED_RANK = 3;
const INFO_RANK = 4;

const FAILED_FINDING = {
	severity: CRITICAL_RANK,
	label: 'Grader Requirements Failed',
	icon: CRITICAL,
} as const;
const BLOCKED_FINDING = {
	severity: CRITICAL_RANK,
	label: 'Blocked Plugin Runs',
	icon: cn(OUTCOME_BLOCKED_ICON, OUTCOME_BLOCKED_TEXT),
} as const;
const ERRORS_FINDING = {
	severity: CRITICAL_RANK,
	label: 'Errored / Finished Plugin Runs',
	icon: cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT),
} as const;
const UNRESOLVED_FINDING = {
	severity: ELEVATED_RANK,
	label: 'Unresolved Evidence',
	icon: UNRESOLVED,
} as const;
const REPEATED_FINDING = {
	severity: ELEVATED_RANK,
	label: 'Repeated Drop',
	icon: cn('icon-[lucide--trending-down]', ELEVATED_CAUTION),
} as const;
const DROP_FINDING = {
	severity: WARNING_RANK,
	label: 'Score Drop',
	icon: 'icon-[lucide--arrow-down-right] text-caution',
} as const;
const UNEXPECTED_FINDING = {
	severity: WARNING_RANK,
	label: 'Unexpected Trigger',
	icon: cn(UNEXPECTED_TRIGGER_ICON, 'text-caution'),
} as const;
const SATURATED_FINDING = {
	severity: INFO_RANK,
	label: 'Saturated Target',
	icon: 'icon-[lucide--gauge] text-muted-foreground',
} as const;
type DiagnosticSeverity = (typeof DIAGNOSTIC_KEY)[number]['severity'];
export const DIAGNOSTIC_KEY = [
	FAILED_FINDING,
	BLOCKED_FINDING,
	ERRORS_FINDING,
	UNRESOLVED_FINDING,
	REPEATED_FINDING,
	DROP_FINDING,
	UNEXPECTED_FINDING,
	SATURATED_FINDING,
].sort(bySeverity);

export const DIAGNOSTIC = tv({
	slots: { badge: '', caseId: '' },
	variants: {
		severity: {
			[CRITICAL_RANK]: { badge: TONE_NEGATIVE, caseId: 'text-loss' },
			[ELEVATED_RANK]: { badge: ELEVATED_BADGE, caseId: ELEVATED_CAUTION },
			[WARNING_RANK]: { badge: TONE_CAUTION, caseId: 'text-caution' },
			[INFO_RANK]: { badge: TONE_NEUTRAL, caseId: 'text-muted-foreground' },
		},
	},
})();

const GRADER_TABLE = cn(
	DETAIL_TABLE,
	'@max-3xl/cases:[&_tr]:gap-y-0 @max-3xl/cases:[&_td[data-label]]:border-t @max-3xl/cases:[&_td[data-label]]:py-2 @max-3xl/cases:[&_tbody_th]:pb-2 @max-3xl/cases:[&_tbody_th]:font-semibold',
);

export interface Finding {
	readonly severity: DiagnosticSeverity;
	readonly label: string;
	readonly icon: string;
	readonly count?: string | number;
	readonly requirements?: boolean;
	/** What a hover says besides the label. */
	readonly title?: string;
	readonly children?: JSX.Element;
}

/** The first pill sets the Case order and the color of its ID. */
export function diagnosticsOf(
	{
		summary: {
			enforcement,
			flags,
			triggers,
			plugin: {
				summary: { runs, passes },
			},
			baseline: {
				summary: { passes: baselinePasses, runs: baselineRuns },
			},
		},
	}: Pick<CaseRow, 'summary'>,
	current: PluginReading | undefined,
	drop: ScoreDrop | undefined,
) {
	let failed = enforcement.failed.length > 0;
	let unresolved = enforcement.unresolved.length > 0;
	for (const comparison of enforcement.comparisons) {
		switch (comparison.decision) {
			case 'unattainable':
			case 'failed':
				failed = true;
				break;
			case 'unresolved':
				unresolved ||= hasPluginGap(comparison);
				break;
			case 'passed':
			case 'cleared':
				break;
		}
		if (failed && unresolved) break;
	}

	const findings: Finding[] = [];
	if (failed) findings.push({ ...FAILED_FINDING, requirements: true });
	if (unresolved) findings.push({ ...UNRESOLVED_FINDING, requirements: true });

	const { blocked } = enforcement;
	if (blocked.length > 0) {
		findings.push({
			...BLOCKED_FINDING,
			count: blocked.length,
			children: (
				<tr>
					<td>
						Attempts {blocked.map(attempt => `#${attempt}`).join(' ')} failed a check of
						an earlier message.
					</td>
				</tr>
			),
		});
	}
	if (typeof current !== 'undefined' && current.errors > 0) {
		const { errors, finished: total } = current;

		findings.push({
			...ERRORS_FINDING,
			label: `Plugin Errors: ${errors} of ${total} finished ${total === 1 ? 'Run' : 'Runs'} errored.`,
			count: `${errors}/${total}`,
		});
	}

	if (runs === 0 && !unresolved) {
		findings.push({
			...UNRESOLVED_FINDING,
			children: (
				<tr>
					<td>No Counted Plugin Runs</td>
				</tr>
			),
		});
	}

	if (typeof drop !== 'undefined') {
		findings.push({
			...(isRepeated(drop) ? REPEATED_FINDING : DROP_FINDING),
			children: <DropRows drop={drop} />,
		});
	}

	if (triggers.unexpected.length > 0) {
		findings.push({
			...UNEXPECTED_FINDING,
			children: (
				<>
					<For each={triggers.unexpected}>
						{trigger => (
							<tr>
								<td>
									<TriggerBadge state="unexpected">
										{trigger.fired}/{triggers.runs}
									</TriggerBadge>
								</td>
								<td class="w-full text-left">
									<code class="wrap-anywhere">{triggerName(trigger)}</code>
								</td>
							</tr>
						)}
					</For>
				</>
			),
		});
	}

	if (flags.length > 0) {
		findings.push({
			...SATURATED_FINDING,
			title: 'Saturated Target: This target already passes without the plugin.',
			children: (
				<tr>
					<td>
						This target already passes without the plugin ({baselinePasses}/
						{baselineRuns}). With it, the score is the same ({passes}/{runs}). Keep it
						as a canary with <code>role: canary</code> in its <code>+prompt.md</code>.
						Then write a harder target.
					</td>
				</tr>
			),
		});
	}

	return findings.sort(bySeverity);
}

/** The means of one drop, how often each Condition reached the Case, and the scores of each Attempt that both ran. */
function DropRows({ drop: { to, baseline, pin, reached, bounded } }: { drop: ScoreDrop }) {
	return (
		<>
			<Show when={bounded}>
				<tr>
					<td colspan={2} class="text-muted-foreground">
						<p class="max-w-78">
							The minimum drop compares the lowest possible reference score with the
							highest possible Plugin score.
						</p>
					</td>
				</tr>
			</Show>
			<Show when={baseline} keyed>
				{fall => <FallRow source="Baseline" fall={fall} to={to} />}
			</Show>
			<Show when={pin} keyed>
				{fall => <FallRow source="Pinned Plugin" fall={fall} to={to} />}
			</Show>
			<tr>
				<td class="w-full" title="Attempts that reached this case">
					Reached
				</td>
				<td aria-label="Reached Attempts">
					<div class="flex justify-end gap-1.5">
						<For each={CONDITIONS}>
							{condition => (
								<Pill compact kind={conditionLabel(condition)} tone="neutral">
									<span class="font-semibold tabular-nums">
										{reached[condition].completed}/{reached[condition].finished}
									</span>
								</Pill>
							)}
						</For>
					</div>
				</td>
			</tr>
			<Show when={baseline} keyed>
				{({ pairs }) => (
					<For each={pairs}>
						{({ attempt, baseline, plugin }) => (
							<tr class="text-muted-foreground">
								<td>Attempt #{attempt}</td>
								<td class="text-right whitespace-nowrap">
									<span class={RATE_GRID}>
										<MetricValues
											from={scoreText(baseline)}
											to={scoreText(plugin)}
										/>
									</span>
								</td>
							</tr>
						)}
					</For>
				)}
			</Show>
		</>
	);
}

interface FallRowProps {
	readonly source: string;
	readonly fall: NonNullable<ScoreDrop['pin']>;
	/** The mean score with the Plugin. */
	readonly to: number;
}

function FallRow({ source, fall: { from, change }, to }: FallRowProps) {
	return (
		<tr>
			<td class="w-full">{source}</td>
			<td class="pass-drop" title={`Mean Score: ${source} \u2192 Current Plugin`}>
				<div class="grid grid-cols-[1fr_repeat(3,max-content)] items-center gap-x-0.75 whitespace-nowrap">
					<Metric from={scoreSample(from)} to={scoreSample(to)} delta={change} />
				</div>
			</td>
		</tr>
	);
}

/** A Blocked Run of a Canary has no score. */
function scoreText(score: number | null) {
	return score === null ? 'Blocked' : formatRate(score);
}

function bySeverity(
	{ severity: a }: Pick<Finding, 'severity'>,
	{ severity: b }: Pick<Finding, 'severity'>,
) {
	return a - b;
}

export function Diagnostic({
	id,
	finding: { label, title = label, severity, icon, count, children, requirements },
}: {
	id: string;
	finding: Finding;
}) {
	const badge = DIAGNOSTIC.badge({ severity });
	const mark = count === 1 ? null : count;
	const trigger = (
		<Badge class={badge} title={title} icon={icon}>
			{mark}
		</Badge>
	);
	const button = { label: `${label} for ${id}`, class: cn(PILL_BUTTON, 'min-h-7'), trigger };
	return (
		<Switch
			fallback={
				<Badge class={badge} title={label} icon={icon}>
					<span class="sr-only">{label}</span>
					<span aria-hidden="true" class="contents">
						{mark}
					</span>
				</Badge>
			}
		>
			<Match when={requirements}>
				<PopoverButton id={`requirements-case-${id}`} {...button} />
			</Match>
			<Match when={typeof children !== 'undefined'}>
				<Popover id={`diagnostic-${label}-${id}`} {...button}>
					<table class="findings -m-3 text-right text-xs [&_td]:px-3 [&_td]:py-2 [&_td:first-child]:text-left [&_td:first-child]:text-muted-foreground [&_td+td]:pl-1">
						<caption class={POPOVER_HEADING}>{label}</caption>
						<tbody class="divide-y">{children}</tbody>
					</table>
				</Popover>
			</Match>
		</Switch>
	);
}

interface RequirementProps {
	readonly caseId: string;
	readonly graders: readonly GraderComparison[];
	readonly runs: readonly RunRecord[];
}

export function RequirementTable({ caseId, graders, runs }: RequirementProps) {
	const rows = graders.filter(({ allowances }) => allowances.length > 0);
	return (
		<Show when={rows.length > 0}>
			<div class={POPOVER_TITLE} aria-hidden="true">
				<span class="sticky left-0">Grader Requirements</span>
			</div>
			<table
				class={cn(
					GRADER_TABLE,
					'w-full text-right text-xs tabular-nums @max-3xl/cases:[&_td]:gap-3 [&_td]:align-middle [&_th]:align-middle',
				)}
			>
				<caption class="sr-only">Grader Requirements</caption>
				<thead class="border-b">
					<tr class="h-7 text-muted-foreground *:font-medium">
						<th scope="col" class="w-full text-left">
							Grader
						</th>
						<th scope="col" class="pl-4 text-left">
							Evidence
						</th>
						<th scope="col" class="pl-4 text-left">
							Plugin Requirement
						</th>
						<th scope="col" class="pl-4">
							Limit
						</th>
						<th scope="col" class="pl-4">
							Possible Rate
						</th>
						<th scope="col" class="pl-4">
							Result
						</th>
					</tr>
				</thead>
				<For each={rows}>
					{({ id, allowances }, index) => (
						<RequirementGroup
							id={id}
							allowances={allowances}
							target={`${index()}-${caseId}`}
							runs={runs}
						/>
					)}
				</For>
			</table>
		</Show>
	);
}

function RequirementGroup({ id, allowances, target, runs }: RequirementGroupProps) {
	const active = allowances.find(item => item.decision !== 'cleared');
	return (
		<tbody class="border-t">
			<For each={allowances}>
				{(allowance, position) => {
					const { source, policy, decision } = allowance;
					return (
						<tr class={cn(FACET_ROW, 'h-9')}>
							<Show when={position() === 0}>
								<th
									scope="rowgroup"
									rowspan={allowances.length}
									class="text-left font-normal"
								>
									<code class="wrap-anywhere">{id}</code>
								</th>
								<td rowspan={allowances.length} class="pl-4" data-label="Evidence">
									<Show when={runs.length > 0 && active} keyed>
										{finding => (
											<div class="flex items-center gap-1">
												<EvidencePills
													id={target}
													finding={finding}
													runs={runs}
												/>
											</div>
										)}
									</Show>
								</td>
							</Show>
							<td
								class="pl-4 text-left text-muted-foreground"
								data-label="Plugin Requirement"
								title={`${absoluteLabel(policy)} (${source})`}
							>
								{rateLabel(policy)}
							</td>
							<Show
								when={allowance.decision !== 'cleared' && allowance}
								keyed
								fallback={<td colspan={2} aria-label="Cleared" />}
							>
								{finding => <RequirementRate finding={finding} />}
							</Show>
							<td class="pl-4" data-label="Result">
								<DecisionBadge class="ml-auto flex w-fit" decision={decision} />
							</td>
						</tr>
					);
				}}
			</For>
		</tbody>
	);
}

function rateLabel(policy: Requirement['policy']) {
	switch (policy) {
		case 'minPassRate':
			return 'Pass Rate';
		case 'maxFailureRate':
			return 'Failure Rate';
		case 'minResolutionRate':
			return 'Resolution Rate';
	}
}

function RequirementRate({ finding }: { finding: Requirement }) {
	const { limit, policy, interrupted } = finding;
	const { attempts, lower, upper, threshold } = absoluteEvidence(finding);
	const { direction, sign } =
		policy === 'maxFailureRate'
			? { direction: 'At most', sign: '\u2264' }
			: { direction: 'At least', sign: '\u2265' };
	const possible = lower === upper ? String(lower) : `${lower} to ${upper}`;
	return (
		<>
			<td
				class="pl-4"
				data-label="Limit"
				aria-label={`${direction} ${threshold} of ${limit.per}`}
			>
				<Badge class={cn(TONE_NEUTRAL, 'ml-auto flex w-fit')}>
					<span class="text-muted-foreground">{sign}</span>
					<span>
						{threshold}
						<span class="text-muted-foreground">/{limit.per}</span>
					</span>
				</Badge>
			</td>
			<td
				class="pl-4"
				data-label="Possible Rate"
				aria-label={`${possible} of ${attempts}`}
				title={interrupted > 0 ? `${interrupted} of these Attempts were interrupted.` : ''}
			>
				<span>
					<Show when={lower !== upper}>
						{lower}
						<span class="text-muted-foreground">/{attempts} to </span>
					</Show>
					{upper}
					<span class="text-muted-foreground">/{attempts}</span>
				</span>
			</td>
		</>
	);
}

interface RequirementGroupProps extends Pick<GraderComparison, 'id' | 'allowances'> {
	readonly target: string;
	readonly runs: readonly RunRecord[];
}

export function ComparisonTable({
	rows,
	graders,
}: {
	rows: readonly ComparisonDecision[];
	graders: readonly GraderComparison[];
}) {
	if (rows.length === 0) return null;

	const hasRecommendations = rows.some(row => hasRecommendation(row));
	const samples = new Map(graders.values().map(grader => [grader.id, grader]));
	return (
		<div class="first:-mt-3 not-first:mt-2">
			<div class={cn(POPOVER_HEADING, '-mx-3 mb-2')} aria-hidden="true">
				<span class="sticky left-0">Grader Comparisons</span>
			</div>
			<table
				class={cn(
					GRADER_TABLE,
					'w-full text-right text-xs tabular-nums @3xl/cases:[&_td]:py-2 @3xl/cases:[&_tr>:not(:first-child)]:pl-4',
				)}
			>
				<caption class="sr-only">Grader Comparisons</caption>
				<thead class="border-b">
					<tr class="h-7 text-muted-foreground *:font-medium">
						<th scope="col" class={cn('text-left', { 'w-full': !hasRecommendations })}>
							Grader
						</th>
						<th scope="col" class="text-left">
							Metric
						</th>
						<th scope="col" class="text-left">
							Comparison
						</th>
						<th scope="col">Observed Change</th>
						<th scope="col">Required Change</th>
						<th scope="col">Result</th>
						<Show when={hasRecommendations}>
							<th scope="col" class="w-full text-left">
								Recommendation
							</th>
						</Show>
					</tr>
				</thead>
				<tbody class="divide-y">
					<For each={rows}>
						{comparison => {
							const { grader, policy, limit, decision, source } = comparison;
							let explanation: string | undefined;
							let recommendation: string | undefined;
							switch (comparison.decision) {
								case 'unattainable': {
									const maximum = formatChange(comparison.ceiling);
									explanation = `A perfect Plugin pass rate would yield a Change of ${maximum}.`;
									recommendation = `Reconsider this requirement. The maximum possible Change is ${maximum}.`;
									break;
								}
								case 'unresolved':
									explanation = comparisonReason(comparison.reason);
									recommendation = recommendationFor(comparison);
									break;
								case 'passed':
								case 'failed':
								case 'cleared':
									break;
							}

							const historical = policy !== 'minPassRateChange';
							const compared = historical ? PINNED_TO_CURRENT : COMPARED;
							return (
								<tr class={cn(FACET_ROW, 'h-9')}>
									<th scope="row" class="text-left font-normal">
										<code class="wrap-anywhere" title={source}>
											{grader}
										</code>
									</th>
									<td class="text-left text-muted-foreground" data-label="Metric">
										{metricLabel(policy)}
									</td>
									<td
										class="text-left"
										data-label="Comparison"
										aria-label={compared}
									>
										<Badge class={cn(TONE_NEUTRAL, 'bg-muted')}>
											{compared}
										</Badge>
									</td>
									<td data-label="Observed Change">
										<Observed
											comparison={comparison}
											sample={samples.get(grader)}
										/>
									</td>
									<td data-label="Required Change">
										<Show when={limit} keyed>
											{({ passes, per }) => (
												<Badge
													class={TONE_NEUTRAL}
													title={`${policyLabel(policy)}: ${passes}/${per}`}
												>
													<span class="text-muted-foreground">
														{'\u2265'}
													</span>
													<span>
														{formatPassRateChange(
															historical
																? -passes / per
																: passes / per,
														)}
													</span>
												</Badge>
											)}
										</Show>
									</td>
									<td data-label="Result">
										<DecisionBadge
											decision={decision}
											explanation={explanation}
										/>
									</td>
									<Show when={hasRecommendations}>
										<td
											data-label="Recommendation"
											class="whitespace-normal text-muted-foreground @3xl/cases:text-left"
										>
											{recommendation}
										</td>
									</Show>
								</tr>
							);
						}}
					</For>
				</tbody>
			</table>
		</div>
	);
}

function hasRecommendation({ decision }: ComparisonDecision) {
	switch (decision) {
		case 'unattainable':
		case 'unresolved':
			return true;
		case 'passed':
		case 'failed':
		case 'cleared':
			return false;
	}
}

function recommendationFor({ reason }: Extract<ComparisonDecision, { decision: 'unresolved' }>) {
	switch (reason) {
		case 'uncertain-plugin':
			return 'Review the unresolved Plugin Runs.';
		case 'uncertain-reference':
			return 'Check the missing Baseline or Pin Evidence.';
		case 'incomplete-plugin':
			return 'Complete the Plugin Runs.';
		case 'incomplete-baseline':
			return 'Complete the Baseline Runs.';
		case 'missing-pin':
			return 'Establish a Pin for this comparison.';
		case 'unmatched-case':
			return 'Check whether the Pin covers this Case.';
		case 'missing-pinned-plugin':
			return 'Check the Plugin pass rate in the Pin.';
		case 'missing-pinned-baseline':
			return 'Check the Baseline pass rate in the Pin.';
	}
}

function metricLabel(policy: ComparisonDecision['policy']) {
	switch (policy) {
		case 'minPassRateChange':
			return 'Pass Rate';
		case 'maxPassRateDrop':
			return 'Plugin Pass Rate';
		case 'maxEffectDrop':
			return 'Plugin Effect';
	}
}

function Observed({
	comparison,
	sample,
}: {
	comparison: ComparisonDecision;
	sample: GraderComparison | undefined;
}) {
	if (!('change' in comparison)) return null;

	const {
		policy,
		change: { lower, upper },
	} = comparison;
	if (lower !== upper) {
		return (
			<span class="inline-flex w-max items-center gap-1.5 whitespace-nowrap text-muted-foreground">
				<span class={changeText(percentChangeSign(lower))}>
					{formatPassRateChange(lower)}
				</span>
				<span aria-hidden="true" class="icon-[lucide--arrow-right] text-muted-foreground" />
				<span class="sr-only">to</span>
				<span class={changeText(percentChangeSign(upper))}>
					{formatPassRateChange(upper)}
				</span>
			</span>
		);
	}

	const delta = <Change class="ms-0 min-w-[9ch]" delta={lower} format={formatPassRateChange} />;

	if (typeof sample === 'undefined') return delta;

	const { baseline, plugin, pinned, compared } = sample;
	let from: MetricSample;
	let to: MetricSample;
	let title: string;
	switch (policy) {
		case 'minPassRateChange':
			from = passSample(baseline);
			to = passSample(plugin);
			title = COMPARED;
			break;
		case 'maxPassRateDrop':
			from = passSample(pinned?.plugin);
			to = passSample(compared?.plugin);
			title = 'Pinned Plugin → Current Plugin';
			break;
		case 'maxEffectDrop':
			from = changeSample(pinned?.change?.passRateChange);
			to = changeSample(compared?.change?.passRateChange);
			title = 'Pinned Plugin Effect → Current Plugin Effect';
			break;
	}

	return (
		<span class="inline-flex w-max items-center gap-2 whitespace-nowrap">
			<span class={RATE_GRID} title={title}>
				<Metric from={from} to={to} historical={policy !== 'minPassRateChange'} />
			</span>
			{delta}
		</span>
	);
}
