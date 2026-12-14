import type { PassDrop, PluginReading, Report, ReportedCase } from '@ascendo/core';
import { formatRate } from '@ascendo/format';
import { Pill } from '@ascendo/ui/pill.tsx';
import { TONE } from '@ascendo/ui/tone.ts';
import { TriggerBadge } from '@ascendo/ui/trigger.tsx';

interface PassCountsProps {
	readonly summary: ReportedCase;
	readonly pin: Report['pin'];
	readonly drops: readonly PassDrop[];
}

/** Each available comparison count and the observed drop against that reference. */
export function PassCounts({ summary, pin, drops }: PassCountsProps) {
	const { baseline, plugin } = summary;
	const pinned = pin?.cases[summary.id];
	const baselineDrop = drops.find(({ reference }) => reference === 'Baseline');
	const pinDrop = drops.find(({ reference }) => reference === 'Pin');
	return (
		<div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-b py-2">
			<span class="font-medium">Passed</span>
			{baseline.summary.runs === 0 ? null : (
				<PassCount label="Baseline" {...baseline.summary} drop={baselineDrop} />
			)}
			{typeof pinned?.details === 'undefined' || pinned.runs === 0 ? null : (
				<PassCount
					label="Pin"
					passes={pinned.details.passes}
					runs={pinned.runs}
					drop={pinDrop}
				/>
			)}
			<PassCount label="Plugin" {...plugin.summary} />
		</div>
	);
}

function PassCount({ label, passes, runs, drop }: PassCountProps) {
	return (
		<Pill kind={label} tone="neutral">
			<span class="font-mono font-semibold">
				{passes}/{runs}
			</span>
			{typeof drop === 'undefined' ? null : <PassWarning lostMajority={drop.lostMajority} />}
		</Pill>
	);
}

/** The strongest observed pass-rate drop on a folded Case. */
export function PassWarning({ lostMajority }: { lostMajority: boolean }) {
	return (
		<span class={lostMajority ? TONE.negative : TONE.caution}>
			<span
				aria-hidden="true"
				class={
					lostMajority ? 'icon-[lucide--triangle-alert]' : 'icon-[lucide--trending-down]'
				}
			/>
			{lostMajority ? 'Lost Majority' : 'Pass Rate Drop'}
		</span>
	);
}

interface PassCountProps {
	readonly label: string;
	readonly passes: number;
	readonly runs: number;
	readonly drop?: PassDrop | undefined;
}

/** Diagnostics for the current and pinned Plugin Runs. */
export function PluginReadings({ rows }: { rows: readonly PluginReading[] }) {
	return rows.length === 0 ? null : (
		<div class="flex flex-wrap gap-x-8 gap-y-3 border-b py-2">
			{rows.map(reading => (
				<TriggerReadings {...reading} />
			))}
		</div>
	);
}

function TriggerReadings({ source, runs, errors, finished, triggers }: PluginReading) {
	const label = source === 'Pin' ? 'Pin' : 'Current Plugin';
	return (
		<section aria-label={`${label} diagnostics`} class="max-w-full space-y-1">
			<div class="flex items-center gap-2">
				<span class="font-medium">{label}</span>
				{finished === 0 ? null : (
					<Pill kind="Errors" tone={errors > 0 ? 'caution' : 'neutral'}>
						{errors > 0 ? (
							<span
								aria-hidden="true"
								class="icon-[lucide--circle-alert] text-loss"
							/>
						) : null}
						<span class="font-mono font-semibold">
							{errors}/{finished}
						</span>
					</Pill>
				)}
			</div>
			{triggers.length === 0 ? null : (
				<table class="text-right whitespace-nowrap">
					<caption class="sr-only">{label} Trigger diagnostics</caption>
					<thead class="border-b text-muted-foreground">
						<tr class="h-6 *:font-medium *:not-first:pl-4">
							<th scope="col" class="text-left">
								Trigger
							</th>
							<th scope="col">Fired</th>
							<th scope="col">Mean When Fired</th>
							<th scope="col">Mean When Skipped</th>
						</tr>
					</thead>
					<tbody>
						{triggers.map(trigger => (
							<TriggerRow trigger={trigger} runs={runs} />
						))}
					</tbody>
				</table>
			)}
		</section>
	);
}

function TriggerRow({
	trigger,
	runs,
}: {
	readonly trigger: PluginReading['triggers'][number];
	readonly runs: number;
}) {
	const { fired, unexpected, label, firedMean, skippedMean } = trigger;
	let state: 'unexpected' | 'silent' | 'fired' | 'partial' = 'partial';
	if (unexpected) state = 'unexpected';
	else if (fired === 0) state = 'silent';
	else if (fired === runs) state = 'fired';
	return (
		<tr class="h-7 border-b last:border-b-0 *:not-first:pl-4">
			<th scope="row" class="max-w-80 text-left font-normal whitespace-normal">
				<code class="wrap-anywhere">{label}</code>
			</th>
			<td>
				{runs === 0 ? (
					'-'
				) : (
					<TriggerBadge state={state}>
						{unexpected ? 'Unexpected ' : null}
						{fired}/{runs}
					</TriggerBadge>
				)}
			</td>
			<td>{typeof firedMean === 'number' ? formatRate(firedMean) : '-'}</td>
			<td>{typeof skippedMean === 'number' ? formatRate(skippedMean) : '-'}</td>
		</tr>
	);
}
