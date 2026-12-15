import {
	pluginReadings,
	type PassDrop,
	type PluginReading,
	type Report,
	type ReportedCase,
} from '@ascendo/core';
import { formatRate } from '@ascendo/format';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { TriggerBadge } from '@ascendo/ui/trigger.tsx';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

interface CaseDiagnosticsProps {
	readonly summary: ReportedCase;
	readonly pin: Report['pin'];
	readonly drops: readonly PassDrop[];
}

/** Keep drops and errors visible above the Attempts. Disclose the Trigger means on demand. */
export function CaseDiagnostics({ summary, pin, drops }: CaseDiagnosticsProps) {
	const rows = pluginReadings(summary, pin);
	const hasTriggers = rows.some(({ triggers }) => triggers.length > 0);
	const passes = (
		<Show when={drops.length > 0}>
			<PassCounts summary={summary} pin={pin} drops={drops} />
		</Show>
	);
	const errorCounts = rows.map(({ source, errors, finished }) => (
		<Show when={finished > 0}>
			<span
				class={hasTriggers && errors === 0 ? 'hidden group-open/diagnostics:flex' : 'flex'}
			>
				<Pill
					compact
					kind={source === 'Pin' ? 'Pin Errors' : 'Plugin Errors'}
					tone={errors > 0 ? 'caution' : 'neutral'}
				>
					<span class="font-mono font-semibold">
						{errors}/{finished}
					</span>
				</Pill>
			</span>
		</Show>
	));
	const strip = 'flex flex-wrap items-center gap-x-2 gap-y-1 py-2';
	return (
		<Show
			when={hasTriggers}
			fallback={
				<div class={cn(strip, 'border-b empty:hidden')}>
					{passes}
					{errorCounts}
				</div>
			}
		>
			<details class="group/diagnostics border-b">
				<summary class={cn(strip, 'cursor-pointer list-none hover:bg-muted/40')}>
					{passes}
					<span class="flex items-center gap-1 font-medium">
						<span
							aria-hidden="true"
							class="icon-[lucide--chevron-right] group-open/diagnostics:rotate-90"
						/>
						Trigger Details
					</span>
					{errorCounts}
				</summary>
				<div class="overflow-x-auto pb-2">
					<table class="text-right whitespace-nowrap">
						<caption class="sr-only">Trigger Details for {summary.id}</caption>
						<thead class="text-muted-foreground">
							<tr class="h-7 *:font-medium">
								<th scope="col" class="pr-4 text-left">
									Source
								</th>
								<th scope="col" class="text-left">
									Trigger
								</th>
								<th scope="col" class="pl-4">
									Fired
								</th>
								<th scope="col" class="pl-4">
									Mean When Fired
								</th>
								<th scope="col" class="pl-4">
									Mean When Skipped
								</th>
							</tr>
						</thead>
						{rows.map(({ source, triggers, runs }) => (
							<tbody class="empty:hidden">
								{triggers.map((trigger, index) => (
									<tr class={FACET_ROW}>
										<Show when={index === 0}>
											<FacetCell span={triggers.length}>
												{source === 'Pin' ? 'Pin' : 'Current Plugin'}
											</FacetCell>
										</Show>
										<TriggerCells trigger={trigger} runs={runs} />
									</tr>
								))}
							</tbody>
						))}
					</table>
				</div>
			</details>
		</Show>
	);
}

/** Each available comparison count and the observed drop against that reference. */
function PassCounts({ summary, pin, drops }: CaseDiagnosticsProps) {
	const { baseline, plugin } = summary;
	const pinned = pin?.cases[summary.id];
	const baselineDrop = drops.find(({ reference }) => reference === 'Baseline');
	const pinDrop = drops.find(({ reference }) => reference === 'Pin');
	return (
		<>
			<span class="font-medium">Passed</span>
			<Show when={baseline.summary.runs !== 0}>
				<PassCount label="Baseline" {...baseline.summary} drop={baselineDrop} />
			</Show>
			{typeof pinned?.details === 'undefined' || pinned.runs === 0 ? null : (
				<PassCount
					label="Pin"
					passes={pinned.details.passes}
					runs={pinned.runs}
					drop={pinDrop}
				/>
			)}
			<PassCount label="Plugin" {...plugin.summary} />
		</>
	);
}

function PassCount({ label, passes, runs, drop }: PassCountProps) {
	return (
		<Pill compact kind={label} tone="neutral">
			<span class="font-mono font-semibold">
				{passes}/{runs}
			</span>
			<Show when={drop} keyed>
				{({ lostMajority }) => <PassWarning lostMajority={lostMajority} />}
			</Show>
		</Pill>
	);
}

/** The icon carries the same label in a Case summary, a pass count, and the legend. */
export function PassWarning({ lostMajority }: { lostMajority: boolean }) {
	return (
		<Show
			when={lostMajority}
			fallback={
				<Icon class="icon-[lucide--arrow-down-right] text-caution" label="Pass Rate Drop" />
			}
		>
			<Icon
				class="icon-[lucide--trending-down] text-orange-700 dark:text-orange-400"
				label="Lost Majority"
			/>
		</Show>
	);
}

interface PassCountProps {
	readonly label: string;
	readonly passes: number;
	readonly runs: number;
	readonly drop?: PassDrop | undefined;
}

function TriggerCells({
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
	const count = (
		<Show when={runs > 0} fallback="-">
			<TriggerBadge state={state}>
				{unexpected ? 'Unexpected ' : null}
				{fired}/{runs}
			</TriggerBadge>
		</Show>
	);
	return (
		<>
			<th scope="row" class="max-w-80 text-left font-normal whitespace-normal">
				<code class="wrap-anywhere">{label}</code>
			</th>
			<td class="pl-4">{count}</td>
			<td class="pl-4">{typeof firedMean === 'number' ? formatRate(firedMean) : '-'}</td>
			<td class="pl-4">{typeof skippedMean === 'number' ? formatRate(skippedMean) : '-'}</td>
		</>
	);
}
