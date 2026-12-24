import { formatChange, formatPassRateChange, formatRate } from '@ascendo/format';
import {
	absoluteLabel,
	policyLabel,
	comparisonReason,
	absoluteEvidence,
	type ComparisonDecision,
	type GraderComparison,
	type RunRecord,
	triggerName,
	type PluginReading,
	type PassDrop,
	type ReportedCase,
	type Finding as Requirement,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Popover, PopoverButton, POPOVER_HEADING, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { TONE_NEGATIVE, TONE_POSITIVE, TONE_CAUTION, TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { UNEXPECTED_TRIGGER_ICON, firingState, TriggerBadge } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { COMPARED, PINNED_TO_CURRENT } from '#render/page/ui/labels.ts';
import {
	PILL_BUTTON,
	CRITICAL,
	ELEVATED_CAUTION,
	ELEVATED_BADGE,
	UNRESOLVED,
	OUTCOME_ERRORED_ICON,
	OUTCOME_ERRORED_TEXT,
} from '#render/page/ui/marks.ts';

import { EvidencePills } from './evidence.tsx';
import { Metric } from './graders.tsx';
import { changeSample, passSample, type MetricSample } from './metrics.ts';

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
const ERRORS_FINDING = {
	severity: CRITICAL_RANK,
	label: 'Errored / Finished Runs',
	icon: cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT),
} as const;
const UNRESOLVED_FINDING = {
	severity: ELEVATED_RANK,
	label: 'Unresolved Evidence',
	icon: UNRESOLVED,
} as const;
const MAJORITY_FINDING = {
	severity: ELEVATED_RANK,
	label: 'Lost Majority',
	icon: cn('icon-[lucide--trending-down]', ELEVATED_CAUTION),
} as const;
const DROP_FINDING = {
	severity: WARNING_RANK,
	label: 'Pass Rate Drop',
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
export const DIAGNOSTIC_KEY = [
	FAILED_FINDING,
	ERRORS_FINDING,
	UNRESOLVED_FINDING,
	MAJORITY_FINDING,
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

export interface Finding {
	readonly severity: (typeof DIAGNOSTIC_KEY)[number]['severity'];
	readonly label: string;
	readonly icon: string;
	readonly count?: string | number;
	readonly requirements?: boolean;
	readonly children?: JSX.Element;
}

/** The first pill sets the Case order and the color of its ID. */
export function diagnosticsOf(
	{
		enforcement,
		flags,
		triggers,
		plugin: {
			summary: { runs },
		},
		baseline: {
			summary: { finished, runs: completed, mean },
		},
	}: Pick<ReportedCase, 'enforcement' | 'flags' | 'triggers' | 'plugin' | 'baseline'>,
	readings: readonly PluginReading[],
	drops?: readonly PassDrop[],
) {
	let failed = enforcement.failed.length > 0;
	let unresolved = enforcement.unresolved.length > 0;
	const { comparisons } = enforcement;
	if (typeof comparisons !== 'undefined') {
		for (const { decision } of comparisons) {
			switch (findingOf(decision)) {
				case 'failed':
					failed = true;
					break;
				case 'unresolved':
					unresolved = true;
					break;
				case 'passed':
				case 'cleared':
					break;
			}
			if (failed && unresolved) break;
		}
	}

	const findings: Finding[] = [];
	if (failed) findings.push({ ...FAILED_FINDING, requirements: true });
	if (unresolved) findings.push({ ...UNRESOLVED_FINDING, requirements: true });
	for (const { source, errors, finished: total } of [
		{ source: 'Baseline', errors: finished - completed, finished },
		...readings,
	]) {
		if (errors === 0) continue;

		let condition = 'Plugin';
		let prefix = '';
		if (source !== 'Current') {
			condition = source;
			prefix = `${source} `;
		}

		findings.push({
			...ERRORS_FINDING,
			label: `${condition} Errors: ${errors} of ${total} finished ${total === 1 ? 'Run' : 'Runs'} errored.`,
			count: `${prefix}${errors}/${total}`,
		});
	}

	if (runs === 0 && !unresolved) {
		findings.push({
			...UNRESOLVED_FINDING,
			children: (
				<tr>
					<td>No Completed Plugin Runs</td>
				</tr>
			),
		});
	}

	if (typeof drops !== 'undefined') {
		for (const [lostMajority, group] of Map.groupBy(
			drops,
			({ lostMajority }) => lostMajority,
		)) {
			findings.push({
				...(lostMajority ? MAJORITY_FINDING : DROP_FINDING),
				count: group.length,
				children: (
					<For each={group}>
						{({ reference, from, to, change }) => {
							const source = reference === 'Pin' ? 'Pinned Plugin' : 'Baseline';
							return (
								<tr>
									<td>{source}</td>
									<td
										class="pass-drop"
										title={`Pass Rate: ${source} → Current Plugin`}
									>
										<div class="grid grid-cols-[1fr_0.875em_max-content_8.5ch] items-center gap-x-0.75 whitespace-nowrap">
											<Metric
												from={passSample(from)}
												to={passSample(to)}
												delta={change}
											/>
										</div>
									</td>
								</tr>
							);
						}}
					</For>
				),
			});
		}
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
									<code class="wrap-anywhere">{triggerName(trigger)}</code>
								</td>
								<td>
									<TriggerBadge state="unexpected">
										{trigger.fired}/{runs}
									</TriggerBadge>
								</td>
							</tr>
						)}
					</For>
				</>
			),
		});
	}

	if (flags.includes('SATURATED') && typeof mean !== 'undefined') {
		findings.push({
			...SATURATED_FINDING,
			label: `${SATURATED_FINDING.label}: Baseline Mean Score ${formatRate(mean)}. The Plugin has little room to improve.`,
		});
	}

	return findings.sort(bySeverity);
}

function bySeverity({ severity: a }: Finding, { severity: b }: Finding) {
	return a - b;
}

export function Diagnostic({
	id,
	finding: { label, severity, icon, count, children, requirements },
}: {
	id: string;
	finding: Finding;
}) {
	const badge = DIAGNOSTIC.badge({ severity });
	const mark = count === 1 ? null : count;
	const trigger = (
		<Badge class={badge} title={label} icon={icon}>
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

const COMPARISON_GRID = cn(
	'sm:grid sm:grid-cols-[minmax(4rem,1fr)_max-content_max-content_max-content_1em_max-content_max-content_max-content_max-content] sm:gap-x-0.75',
	'sm:[&_:is(thead,tbody,tr)]:col-span-full sm:[&_:is(thead,tbody,tr)]:grid sm:[&_:is(thead,tbody,tr)]:grid-cols-subgrid sm:[&_tr]:items-center',
);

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
				Grader Requirements
			</div>
			<table
				class={cn(
					DETAIL_TABLE,
					'w-full text-right text-xs tabular-nums max-sm:[&_td]:gap-3 [&_td]:align-middle [&_th]:align-middle [&:has(.evidence>button~button)_.evidence]:w-15',
				)}
			>
				<caption class="sr-only">Grader Requirements</caption>
				<thead class="border-b">
					<tr class="h-7 text-muted-foreground *:font-medium">
						<th scope="col" class="text-left">
							Grader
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
					const { badge, icon } = decisionStyle({ decision: findingOf(decision) });
					return (
						<tr class={cn(FACET_ROW, 'sm:h-9')}>
							<Show when={position() === 0}>
								<th
									scope="rowgroup"
									aria-label={id}
									rowspan={allowances.length}
									class="text-left font-normal whitespace-normal"
								>
									<div class="flex items-center gap-2">
										<div class="evidence flex w-7 shrink-0 flex-wrap items-center justify-end gap-1">
											<Show when={active} keyed>
												{finding => (
													<EvidencePills
														id={target}
														finding={finding}
														runs={runs}
													/>
												)}
											</Show>
										</div>
										<code class="wrap-anywhere">{id}</code>
									</div>
								</th>
							</Show>
							<td
								class="pl-4 text-left"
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
								<Badge
									class={badge({ class: 'sm:flex sm:w-fit sm:ml-auto' })}
									icon={icon()}
								>
									{decision}
								</Badge>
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
	const { limit, policy, runs } = finding;
	const { lower, upper, threshold } = absoluteEvidence(finding);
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
				<Badge class={cn(TONE_NEUTRAL, 'sm:flex sm:w-fit sm:ml-auto')}>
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
				aria-label={runs > 0 ? `${possible} of ${runs}` : 'No Runs'}
			>
				<Show when={runs > 0} fallback={<span class="text-muted-foreground">-</span>}>
					<span class="sm:block">
						<Show when={lower !== upper}>
							{lower}
							<span class="text-muted-foreground">/{runs} to </span>
						</Show>
						{upper}
						<span class="text-muted-foreground">/{runs}</span>
					</span>
				</Show>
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
	rows: readonly ComparisonDecision[] | undefined;
	graders: readonly GraderComparison[];
}) {
	if (typeof rows === 'undefined' || rows.length === 0) return null;

	const samples = new Map(graders.values().map(grader => [grader.id, grader]));
	return (
		<div class="first:-mt-3 not-first:mt-2">
			<div class={cn(POPOVER_HEADING, '-mx-3 mb-2')} aria-hidden="true">
				Grader Comparisons
			</div>
			<table
				class={cn(DETAIL_TABLE, COMPARISON_GRID, 'w-full text-right text-xs tabular-nums')}
			>
				<caption class="sr-only">Grader Comparisons</caption>
				<thead class="border-b">
					<tr class="h-7 text-muted-foreground *:font-medium">
						<th scope="col" class="text-left">
							Grader
						</th>
						<th scope="col" class="pl-4 text-left">
							Metric
						</th>
						<th scope="col" class="pl-4 text-left">
							Comparison
						</th>
						<th scope="col" class="pl-4 sm:col-span-4">
							Observed Change
						</th>
						<th scope="col" class="pl-4">
							Required Change
						</th>
						<th scope="col" class="pl-4">
							Result
						</th>
					</tr>
				</thead>
				<tbody class="divide-y">
					<For each={rows}>
						{comparison => {
							const { grader, policy, limit, decision, source } = comparison;
							const { badge, icon } = decisionStyle({
								decision: findingOf(decision),
							});
							let explanation: string | undefined;
							if (comparison.decision === 'unattainable') {
								const maximum = formatChange(comparison.ceiling);
								explanation =
									policy === 'minPassRateChange'
										? `Failed. Even if every Plugin Run passed, the Plugin Effect could reach only ${maximum}.`
										: `Failed. Even if every Plugin Run passed, the best possible Change in Plugin Effect since the Pin would be ${maximum}.`;
							}

							const historical = policy !== 'minPassRateChange';
							const compared = historical ? PINNED_TO_CURRENT : COMPARED;
							return (
								<tr class={cn(FACET_ROW, 'sm:h-auto sm:min-h-8')}>
									<th scope="row" class="text-left font-normal whitespace-normal">
										<code class="wrap-anywhere" title={source}>
											{grader}
										</code>
									</th>
									<td class="pl-4 text-left" data-label="Metric">
										{metricLabel(policy)}
									</td>
									<td
										class="pl-4 text-left"
										data-label="Comparison"
										aria-label={compared}
									>
										<Badge class={cn(TONE_NEUTRAL, 'bg-muted')}>
											{compared}
										</Badge>
									</td>
									<td
										class="pl-4 sm:col-span-4 sm:grid sm:grid-cols-subgrid"
										data-label="Observed Change"
									>
										<Show
											when={
												comparison.decision === 'unresolved' && comparison
											}
											keyed
										>
											{({ reason }) => (
												<span class="col-span-full text-muted-foreground whitespace-normal">
													{comparisonReason(reason)}
												</span>
											)}
										</Show>
										<Show
											when={'change' in comparison && comparison.change}
											keyed
										>
											{change => (
												<Observed
													policy={policy}
													change={change}
													sample={samples.get(grader)}
												/>
											)}
										</Show>
									</td>
									<td class="pl-4" data-label="Required Change">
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
									<td class="pl-4" data-label="Result">
										<Badge class={badge()} title={explanation} icon={icon()}>
											{decision}
											<Show when={explanation}>
												<span class="sr-only">{explanation}</span>
											</Show>
										</Badge>
									</td>
								</tr>
							);
						}}
					</For>
				</tbody>
			</table>
		</div>
	);
}

/** An unattainable requirement failed. */
function findingOf(decision: ComparisonDecision['decision']) {
	return decision === 'unattainable' ? 'failed' : decision;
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
	policy,
	change: { lower, upper },
	sample,
}: {
	policy: ComparisonDecision['policy'];
	change: { readonly lower: number; readonly upper: number };
	sample: GraderComparison | undefined;
}) {
	if (lower !== upper) {
		return (
			<span class="col-span-full whitespace-nowrap">
				{formatPassRateChange(lower)} to {formatPassRateChange(upper)}
			</span>
		);
	}
	if (typeof sample === 'undefined') return null;

	const { baseline, plugin, pinned, passRateChange } = sample;
	let from: MetricSample;
	let to: MetricSample;
	let title: string;
	switch (policy) {
		case 'minPassRateChange':
			from = passSample(baseline);
			to = passSample(plugin);
			title = 'Baseline → Plugin';
			break;
		case 'maxPassRateDrop':
			from = passSample(pinned?.plugin);
			to = passSample(plugin);
			title = 'Pinned Plugin → Current Plugin';
			break;
		case 'maxEffectDrop':
			from = changeSample(pinned?.passRateChange);
			to = changeSample(passRateChange);
			title = 'Pinned Plugin Effect → Current Plugin Effect';
			break;
	}

	return (
		<span
			class="grid grid-cols-[max-content_1em_max-content_max-content] items-center justify-end gap-0.75 whitespace-nowrap sm:col-span-full sm:grid-cols-subgrid"
			title={title}
		>
			<Metric
				from={from}
				to={to}
				delta={lower}
				format={formatPassRateChange}
				historical={policy !== 'minPassRateChange'}
			/>
		</span>
	);
}

const decisionStyle = tv({
	slots: { badge: 'capitalize', icon: '' },
	variants: {
		decision: {
			passed: { badge: TONE_POSITIVE, icon: 'icon-[lucide--check]' },
			failed: { badge: TONE_NEGATIVE, icon: OUTCOME_ERRORED_ICON },
			unresolved: { badge: ELEVATED_BADGE, icon: UNRESOLVED },
			cleared: { badge: TONE_NEUTRAL, icon: 'icon-[lucide--minus]' },
		},
	},
});

export const DETAIL_TABLE = cn(
	'sm:whitespace-nowrap max-sm:block max-sm:[&_thead]:sr-only max-sm:[&_tbody]:block',
	'max-sm:[&_tr]:grid max-sm:[&_tr]:h-auto max-sm:[&_tr]:items-center max-sm:[&_tr]:gap-x-3 max-sm:[&_tr]:gap-y-1 max-sm:[&_tr]:py-1.5 max-sm:[&_th]:col-span-full max-sm:[&_th]:p-0 max-sm:[&_td]:p-0 max-sm:[&_td:empty]:hidden',
	'max-sm:[&_td[data-label]:not(:empty)]:flex max-sm:[&_td]:items-center max-sm:[&_td]:justify-between max-sm:[&_td]:gap-1 max-sm:[&_td[data-label]]:before:text-muted-foreground max-sm:[&_td[data-label]]:before:text-[11px] max-sm:[&_td[data-label]]:before:content-[attr(data-label)]',
);

export function TriggerDetails({
	rows,
	caseId,
}: {
	readonly rows: readonly Pick<PluginReading, 'source' | 'runs' | 'triggers'>[];
	readonly caseId: string;
}) {
	const means = {
		fired: rows.some(({ triggers }) =>
			triggers.some(({ firedMean }) => typeof firedMean === 'number'),
		),
		skipped: rows.some(({ triggers }) =>
			triggers.some(({ skippedMean }) => typeof skippedMean === 'number'),
		),
	};
	return (
		<table class={cn(DETAIL_TABLE, 'trigger-details text-right text-xs')}>
			<caption class="sr-only">Trigger Details for {caseId}</caption>
			<thead class="border-b">
				<tr class="h-7 *:font-semibold">
					<th scope="col" class="pr-4 text-left">
						Source
					</th>
					<th scope="col" class="text-left">
						Trigger
					</th>
					<th scope="col" class="pl-4">
						Fired
					</th>
					<Show when={means.fired}>
						<th scope="col" class="pl-4">
							Mean When Fired
						</th>
					</Show>
					<Show when={means.skipped}>
						<th scope="col" class="pl-4">
							Mean When Skipped
						</th>
					</Show>
				</tr>
			</thead>
			<For each={rows}>
				{({ source, triggers, runs }) => (
					<tbody class="empty:hidden">
						<For each={triggers}>
							{({ fired, unexpected, label, firedMean, skippedMean }, index) => (
								<tr class={FACET_ROW}>
									<Show when={index() === 0}>
										<FacetCell span={triggers.length}>
											{source === 'Pin' ? 'Pin' : 'Current Plugin'}
										</FacetCell>
									</Show>
									<TriggerCells
										means={means}
										fired={fired}
										unexpected={unexpected}
										label={label}
										firedMean={firedMean}
										skippedMean={skippedMean}
										runs={runs}
									/>
								</tr>
							)}
						</For>
					</tbody>
				)}
			</For>
		</table>
	);
}

function TriggerCells({
	means,
	fired,
	unexpected,
	label,
	firedMean,
	skippedMean,
	runs,
}: {
	readonly means: { readonly fired: boolean; readonly skipped: boolean };
	readonly fired: number;
	readonly unexpected: boolean;
	readonly label: string;
	readonly firedMean: number | undefined;
	readonly skippedMean: number | undefined;
	readonly runs: number;
}) {
	let firedRate: string | undefined;
	let skippedRate: string | undefined;

	if (typeof firedMean === 'number') firedRate = formatRate(firedMean);
	if (typeof skippedMean === 'number') skippedRate = formatRate(skippedMean);

	const count = (
		<TriggerBadge state={unexpected ? 'unexpected' : firingState(fired, runs)}>
			<Show when={unexpected}>Unexpected </Show>
			{fired}/{runs}
		</TriggerBadge>
	);

	return (
		<>
			<th scope="row" class="text-left font-normal whitespace-normal">
				<code class="wrap-anywhere">{label}</code>
			</th>
			<td class="pl-4" data-label="Fired">
				{count}
			</td>
			<Show when={means.fired}>
				<td class="pl-4" data-label="Mean When Fired">
					{firedRate}
				</td>
			</Show>
			<Show when={means.skipped}>
				<td class="pl-4" data-label="Mean When Skipped">
					{skippedRate}
				</td>
			</Show>
		</>
	);
}
