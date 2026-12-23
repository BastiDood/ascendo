import { formatChange, formatPassRateChange, formatRate } from '@ascendo/format';
import {
	POLICY_LABELS,
	COMPARISON_REASONS,
	type ComparisonDecision,
	type GraderComparison,
	triggerName,
	type PluginReading,
	type PassDrop,
	type ReportedCase,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Popover, PopoverButton, POPOVER_HEADING, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { TONE_NEGATIVE, TONE_POSITIVE, TONE_CAUTION, TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { UNEXPECTED_TRIGGER_ICON, firingState, TriggerBadge } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { AttemptPills } from '#render/page/ui/attempts.tsx';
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

import { Metric } from './graders.tsx';
import { changeSample, passSample, type MetricSample } from './metrics.ts';

const CRITICAL_RANK = 0;
const ELEVATED_RANK = 1;
const WARNING_RANK = 2;
export const UNFLAGGED_RANK = 3;
const INFO_RANK = 4;

const kinds = {
	failed: { severity: CRITICAL_RANK, label: 'Grader Requirements Failed', icon: CRITICAL },
	errors: {
		severity: CRITICAL_RANK,
		label: 'Errored / Finished Runs',
		icon: cn(OUTCOME_ERRORED_ICON, OUTCOME_ERRORED_TEXT),
	},
	unresolved: { severity: ELEVATED_RANK, label: 'Unresolved Evidence', icon: UNRESOLVED },
	majority: {
		severity: ELEVATED_RANK,
		label: 'Lost Majority',
		icon: cn('icon-[lucide--trending-down]', ELEVATED_CAUTION),
	},
	drop: {
		severity: WARNING_RANK,
		label: 'Pass Rate Drop',
		icon: 'icon-[lucide--arrow-down-right] text-caution',
	},
	unexpected: {
		severity: WARNING_RANK,
		label: 'Unexpected Trigger',
		icon: cn(UNEXPECTED_TRIGGER_ICON, 'text-caution'),
	},
	saturated: {
		severity: INFO_RANK,
		label: 'Saturated Target',
		icon: 'icon-[lucide--gauge] text-muted-foreground',
	},
} as const;

export const diagnosticKey = Object.values(kinds).sort(bySeverity);

export const diagnostic = tv({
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
	readonly severity: (typeof kinds)[keyof typeof kinds]['severity'];
	readonly label: string;
	readonly icon: string;
	readonly count?: string | number;
	readonly headings?: readonly string[];
	readonly graderPanel?: boolean;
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
	const findings: Finding[] = [];
	for (const decision of ['failed', 'unresolved'] as const) {
		const rows = enforcement[decision];
		const graderPanel =
			enforcement.comparisons?.some(({ decision: own }) => findingOf(own) === decision) ===
			true;
		if (rows.length === 0) {
			if (graderPanel) findings.push({ ...kinds[decision], graderPanel });
			continue;
		}

		const missed = rows.some(({ misses }) => misses.length > 0);
		const incomplete = rows.some(({ incomplete }) => incomplete.length > 0);
		const headings = ['Grader', 'Plugin Misses', 'Limit'];
		if (missed) headings.push('Missed Attempts');
		if (incomplete) headings.push('Incomplete Attempts');

		findings.push({
			...kinds[decision],
			headings,
			graderPanel,
			children: (
				<For each={rows}>
					{({
						grader,
						source,
						runs,
						misses,
						maxFailureRate: { failures, per },
						incomplete: gaps,
					}) => (
						<tr class={FACET_ROW}>
							<th scope="row" class="text-left font-normal whitespace-normal">
								<code class="wrap-anywhere" title={source}>
									{grader}
								</code>
							</th>
							<td class="pl-4" data-label="Plugin Misses">
								{misses.length}/{runs}
							</td>
							<td class="pl-4" data-label="Limit">
								{failures}/{per}
							</td>
							<Show when={missed}>
								<td class="pl-4" data-label="Missed Attempts">
									<Show when={misses.length > 0}>
										<AttemptPills kind="Missed" attempts={misses} />
									</Show>
								</td>
							</Show>
							<Show when={incomplete}>
								<td class="pl-4" data-label="Incomplete Attempts">
									<Show when={gaps.length > 0}>
										<AttemptPills kind="Incomplete" attempts={gaps} />
									</Show>
								</td>
							</Show>
						</tr>
					)}
				</For>
			),
		});
	}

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
			...kinds.errors,
			label: `${condition} Errors: ${errors} of ${total} finished ${total === 1 ? 'Run' : 'Runs'} errored.`,
			count: `${prefix}${errors}/${total}`,
		});
	}

	if (
		runs === 0 &&
		enforcement.unresolved.length === 0 &&
		enforcement.comparisons?.some(({ decision }) => decision === 'unresolved') !== true
	) {
		findings.push({
			...kinds.unresolved,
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
				...(lostMajority ? kinds.majority : kinds.drop),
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
			...kinds.unexpected,
			children: (
				<>
					<For each={triggers.unexpected}>
						{trigger => (
							<tr>
								<td>
									<code>{triggerName(trigger)}</code>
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
			...kinds.saturated,
			label: `${kinds.saturated.label}: Baseline Mean Score ${formatRate(mean)}. The Plugin has little room to improve.`,
		});
	}

	return findings.sort(bySeverity);
}

function bySeverity({ severity: a }: Finding, { severity: b }: Finding) {
	return a - b;
}

export function Diagnostic({
	id,
	finding: { label, severity, icon, count, headings, children, graderPanel },
}: {
	id: string;
	finding: Finding;
}) {
	const badge = diagnostic.badge({ severity });
	const mark = count === 1 ? null : count;

	if (graderPanel === true) {
		return (
			<PopoverButton
				id={`Graders-case-${id}`}
				label={`${label} for ${id}`}
				class={cn(PILL_BUTTON, 'min-h-7')}
				trigger={
					<Badge class={badge} title={label} icon={icon}>
						{mark}
					</Badge>
				}
			/>
		);
	}

	return typeof children === 'undefined' ? (
		<Badge class={badge} title={label} icon={icon}>
			<span class="sr-only">{label}</span>
			<span aria-hidden="true" class="contents">
				{mark}
			</span>
		</Badge>
	) : (
		<Popover
			id={`diagnostic-${label}-${id}`}
			label={`${label} for ${id}`}
			class={cn(PILL_BUTTON, 'min-h-7')}
			trigger={
				<Badge class={badge} title={label} icon={icon}>
					{mark}
				</Badge>
			}
		>
			<Show when={headings}>
				<div class={POPOVER_TITLE}>{label}</div>
			</Show>
			<FindingTable label={label} headings={headings}>
				{children}
			</FindingTable>
		</Popover>
	);
}

const COMPARISON_GRID = cn(
	'sm:grid sm:grid-cols-[minmax(4rem,1fr)_max-content_max-content_max-content_1em_max-content_max-content_max-content_max-content] sm:gap-x-0.75',
	'sm:[&_:is(thead,tbody,tr)]:col-span-full sm:[&_:is(thead,tbody,tr)]:grid sm:[&_:is(thead,tbody,tr)]:grid-cols-subgrid sm:[&_tr]:items-center',
);

export function ComparisonTable({
	rows,
	graders,
	findings,
}: {
	rows: readonly ComparisonDecision[] | undefined;
	graders: readonly GraderComparison[];
	findings: readonly Finding[];
}) {
	if (typeof rows === 'undefined' || rows.length === 0) return null;

	const samples = new Map(graders.values().map(grader => [grader.id, grader]));
	return (
		<div class="mt-2">
			<For each={findings}>
				{({ graderPanel, label, headings, children }) =>
					graderPanel === true && typeof headings !== 'undefined' ? (
						<FindingTable label={label} headings={headings} embedded>
							{children}
						</FindingTable>
					) : null
				}
			</For>
			<div class={cn(POPOVER_HEADING, '-mx-3 my-2')} aria-hidden="true">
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
							const { tone, icon } = decisionStyle(decision);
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
										{comparison.decision === 'unresolved' ? (
											<span class="col-span-full text-muted-foreground whitespace-normal">
												{COMPARISON_REASONS[comparison.reason]}
											</span>
										) : null}
										{'change' in comparison ? (
											<Observed
												policy={policy}
												change={comparison.change}
												sample={samples.get(grader)}
											/>
										) : null}
									</td>
									<td class="pl-4" data-label="Required Change">
										{limit === null ? null : (
											<Badge
												class={TONE_NEUTRAL}
												title={`${POLICY_LABELS[policy]}: ${limit.passes}/${limit.per}`}
											>
												<span class="text-muted-foreground">
													{'\u2265'}
												</span>
												<span>
													{formatPassRateChange(
														(historical
															? -limit.passes
															: limit.passes) / limit.per,
													)}
												</span>
											</Badge>
										)}
									</td>
									<td class="pl-4" data-label="Result">
										<Badge
											class={cn(tone, 'capitalize')}
											title={explanation}
											icon={icon}
										>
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

function FindingTable({
	label,
	headings,
	children,
	embedded = false,
}: {
	label: string;
	headings: Finding['headings'];
	children: JSX.Element;
	embedded?: boolean;
}) {
	const hasHeadings = typeof headings !== 'undefined';
	const { table, caption } = findingStyle({ hasHeadings, showCaption: !hasHeadings || embedded });

	return (
		<table class={table()}>
			<caption class={caption()}>{label}</caption>
			<Show when={headings} keyed>
				{columns => (
					<thead class="border-b">
						<tr class="h-7 *:font-semibold [&>th:first-child]:text-left [&>th+th]:pl-4">
							<For each={columns}>{heading => <th scope="col">{heading}</th>}</For>
						</tr>
					</thead>
				)}
			</Show>
			<tbody class="divide-y">{children}</tbody>
		</table>
	);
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
	change,
	sample,
}: {
	policy: ComparisonDecision['policy'];
	change: number;
	sample: GraderComparison | undefined;
}) {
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
				delta={change}
				format={formatPassRateChange}
				historical={policy !== 'minPassRateChange'}
			/>
		</span>
	);
}

/** An unattainable requirement failed. */
function findingOf(decision: ComparisonDecision['decision']) {
	return decision === 'unattainable' ? 'failed' : decision;
}

function decisionStyle(decision: ComparisonDecision['decision']) {
	switch (decision) {
		case 'passed':
			return { tone: TONE_POSITIVE, icon: 'icon-[lucide--check]' };
		case 'failed':
		case 'unattainable':
			return { tone: TONE_NEGATIVE, icon: OUTCOME_ERRORED_ICON };
		case 'unresolved':
			return { tone: ELEVATED_BADGE, icon: UNRESOLVED };
		case 'cleared':
			return { tone: TONE_NEUTRAL, icon: 'icon-[lucide--minus]' };
	}
}

export const DETAIL_TABLE = cn(
	'sm:whitespace-nowrap max-sm:block max-sm:[&_thead]:sr-only max-sm:[&_tbody]:block',
	'max-sm:[&_tr]:grid max-sm:[&_tr]:h-auto max-sm:[&_tr]:items-center max-sm:[&_tr]:gap-x-3 max-sm:[&_tr]:gap-y-1 max-sm:[&_tr]:py-1.5 max-sm:[&_th]:col-span-full max-sm:[&_th]:p-0 max-sm:[&_td]:p-0 max-sm:[&_td:empty]:hidden',
	'max-sm:[&_td[data-label]:not(:empty)]:flex max-sm:[&_td]:items-center max-sm:[&_td]:justify-between max-sm:[&_td]:gap-1 max-sm:[&_td[data-label]]:before:text-muted-foreground max-sm:[&_td[data-label]]:before:text-[11px] max-sm:[&_td[data-label]]:before:content-[attr(data-label)]',
);

const findingStyle = tv({
	slots: { table: 'findings text-right text-xs wrap-anywhere', caption: '' },
	variants: {
		hasHeadings: {
			true: { table: DETAIL_TABLE },
			false: {
				table: '-m-3 [&_td]:px-3 [&_td]:py-2 [&_td:first-child]:text-left [&_td:first-child]:text-muted-foreground [&_td+td]:pl-1',
			},
		},
		showCaption: { true: { caption: POPOVER_HEADING }, false: { caption: 'sr-only' } },
	},
});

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

	const count = unexpected ? (
		<TriggerBadge state="unexpected">
			Unexpected {fired}/{runs}
		</TriggerBadge>
	) : (
		<TriggerBadge state={firingState(fired, runs)}>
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
