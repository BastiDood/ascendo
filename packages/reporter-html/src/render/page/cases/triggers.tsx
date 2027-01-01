import { formatRate } from '@ascendo/format';
import type { PluginReading } from '@ascendo/reporter';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { firingState, TriggerBadge, TriggerSummary, triggerTotals } from '@ascendo/ui/trigger.tsx';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { DETAIL_TABLE, PILL_BUTTON } from '#render/page/ui/marks.ts';

type TriggerRow = Pick<PluginReading, 'source' | 'runs' | 'triggers'>;

interface TriggerPillsProps {
	readonly id: string;
	/** Unique on the page. */
	readonly name: string;
	readonly rows: readonly TriggerRow[];
}

/** The expected and the unexpected Triggers of a Case. Each count opens its firings. */
export function TriggerPills({ id, name, rows }: TriggerPillsProps) {
	return (
		<For each={[false, true]}>
			{unexpected => {
				const own = rows
					.map(({ source, runs, triggers }) => ({
						source,
						runs,
						triggers: triggers.filter(trigger => trigger.unexpected === unexpected),
					}))
					.filter(({ triggers }) => triggers.length > 0);
				const [first] = own;
				if (typeof first === 'undefined') return null;

				const totals = triggerTotals(first.runs, first.triggers);
				const label = unexpected ? 'Unexpected Triggers' : 'Expected Triggers';
				return (
					<Popover
						id={`${label}-${name}`}
						label={`${label} for ${id}`}
						panelClass="@max-3xl/cases:max-w-[min(100cqw,100dvw-1.5rem)]"
						class={cn(PILL_BUTTON, 'min-h-7 gap-1 @max-case-table:min-h-8.5')}
						trigger={
							<>
								<TriggerSummary {...totals} />
								<Show when={first.source === 'Pin'}>Pin</Show>
							</>
						}
					>
						<TriggerDetails rows={own} id={id} />
					</Popover>
				);
			}}
		</For>
	);
}

function TriggerDetails({
	rows,
	id,
}: {
	readonly rows: readonly TriggerRow[];
	readonly id: string;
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
		<table
			class={cn(
				DETAIL_TABLE,
				'trigger-details w-full text-right text-xs @max-3xl/cases:[&_th]:order-first',
			)}
		>
			<caption class="sr-only">Trigger Details for {id}</caption>
			<thead class="border-b">
				<tr class="h-7 *:font-semibold">
					<th scope="col" class="pr-4 text-left">
						Source
					</th>
					<th scope="col" class="pr-4">
						Fired
					</th>
					<th scope="col" class="w-full text-left">
						Trigger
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
			<td class="pr-4" data-label="Fired">
				{count}
			</td>
			<th scope="row" class="text-left font-normal">
				<code class="wrap-anywhere">{label}</code>
			</th>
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
