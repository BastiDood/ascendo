import { triggerName, type PluginReading, type PassDrop, type ReportedCase } from '@ascendo/core';
import { formatRate } from '@ascendo/format';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Popover, POPOVER_HEADING, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { TONE_NEGATIVE, TONE_CAUTION, TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { UNEXPECTED_TRIGGER_ICON, firingState, TriggerBadge } from '@ascendo/ui/trigger.tsx';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { AttemptPills } from '#html/client/ui/attempts.tsx';
import {
	PILL_BUTTON,
	CRITICAL,
	ELEVATED_CAUTION,
	ELEVATED_BADGE,
	UNRESOLVED,
	OUTCOME_ERRORED_ICON,
	OUTCOME_ERRORED_TEXT,
} from '#html/client/ui/marks.ts';

import { Metric } from './graders.tsx';
import { passSample } from './metrics.ts';

const CRITICAL_RANK = 0;
const ELEVATED_RANK = 1;
const WARNING_RANK = 2;
export const UNFLAGGED_RANK = 3;
const INFO_RANK = 4;

const kinds = {
	failed: { severity: CRITICAL_RANK, label: 'Failure Limit Exceeded', icon: CRITICAL },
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
		if (rows.length === 0) continue;

		const missed = rows.some(({ misses }) => misses.length > 0);
		const incomplete = rows.some(({ incomplete }) => incomplete.length > 0);
		const headings = ['Grader', 'Plugin Misses', 'Limit'];
		if (missed) headings.push('Missed Attempts');
		if (incomplete) headings.push('Incomplete Attempts');

		findings.push({
			...kinds[decision],
			headings,
			children: rows.map(
				({
					grader,
					source,
					runs: planned,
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
							{misses.length}/{planned}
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
				),
			),
		});
	}

	for (const { source, errors, finished: total } of [
		{ source: 'Baseline', errors: finished - completed, finished },
		...readings,
	]) {
		if (errors === 0) continue;

		const condition = source === 'Current' ? 'Plugin' : source;
		const prefix = source === 'Current' ? '' : `${source} `;

		findings.push({
			...kinds.errors,
			label: `${condition} Errors: ${errors} of ${total} finished ${total === 1 ? 'Run' : 'Runs'} errored.`,
			count: `${prefix}${errors}/${total}`,
		});
	}

	if (runs === 0 && enforcement.unresolved.length === 0) {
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
				children: group.map(({ reference, from, to, change }) => {
					const source = reference === 'Pin' ? 'Pinned Plugin' : 'Baseline';
					return (
						<tr>
							<td>{source}</td>
							<td
								class="pass-drop [&>.metric]:grid [&>.metric]:grid-cols-[1fr_0.875em_max-content_8.5ch] [&>.metric]:items-center [&>.metric]:gap-x-0.75 [&>.metric]:whitespace-nowrap"
								title={`Pass Rate: ${source} → Current Plugin`}
							>
								<Metric
									from={passSample(from)}
									to={passSample(to)}
									delta={change}
								/>
							</td>
						</tr>
					);
				}),
			});
		}
	}

	if (triggers.unexpected.length > 0) {
		findings.push({
			...kinds.unexpected,
			children: (
				<>
					{triggers.unexpected.map(trigger => (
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
					))}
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
	finding: { label, severity, icon, count, headings, children },
}: {
	id: string;
	finding: Finding;
}) {
	const badge = diagnostic.badge({ severity });
	const mark = (
		<>
			<span class={icon} />
			{count === 1 ? null : count}
		</>
	);
	return typeof children === 'undefined' ? (
		<span class={badge} title={label}>
			<span class="sr-only">{label}</span>
			<span aria-hidden="true" class="contents">
				{mark}
			</span>
		</span>
	) : (
		<Popover
			id={`diagnostic-${label}-${id}`}
			label={`${label} for ${id}`}
			class={cn(PILL_BUTTON, 'min-h-7')}
			trigger={
				<span class={badge} title={label}>
					{mark}
				</span>
			}
		>
			<Show when={headings}>
				<div class={POPOVER_TITLE}>{label}</div>
			</Show>
			<table
				class={cn(
					'findings text-right text-xs wrap-anywhere',
					typeof headings === 'undefined'
						? '-m-3 [&_td]:px-3 [&_td]:py-2 [&_td:first-child]:text-left [&_td:first-child]:text-muted-foreground [&_td+td]:pl-1'
						: DETAIL_TABLE,
				)}
			>
				<caption class={typeof headings === 'undefined' ? POPOVER_HEADING : 'sr-only'}>
					{label}
				</caption>
				<Show when={headings} keyed>
					{columns => (
						<thead class="border-b">
							<tr class="h-7 *:font-semibold">
								{columns.map((heading, index) => (
									<th scope="col" class={index === 0 ? 'text-left' : 'pl-4'}>
										{heading}
									</th>
								))}
							</tr>
						</thead>
					)}
				</Show>
				<tbody class="divide-y">{children}</tbody>
			</table>
		</Popover>
	);
}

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
			{rows.map(({ source, triggers, runs }) => (
				<tbody class="empty:hidden">
					{triggers.map(({ fired, unexpected, label, firedMean, skippedMean }, index) => (
						<tr class={FACET_ROW}>
							<Show when={index === 0}>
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
					))}
				</tbody>
			))}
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
