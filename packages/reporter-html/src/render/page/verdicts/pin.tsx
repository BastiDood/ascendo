import { formatCount } from '@ascendo/format';
import {
	conditionLabel,
	partLabel,
	shortReportId,
	type PinChange,
	type PinComparison,
	type SettingChange,
} from '@ascendo/reporter';
import { Timestamp } from '@ascendo/ui/date-time.island.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { PopoverButton, PopoverPanel, POPOVER_HEADING } from '@ascendo/ui/popover.tsx';
import { Value } from '@ascendo/ui/value.tsx';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';
import type { JsonValue } from 'type-fest';

/** The pinned report and when it started. */
export function PinIdentity({ pin }: { pin: PinComparison }) {
	return (
		<Pill kind="Pin" tone="neutral">
			<span class="font-mono font-semibold">{shortReportId(pin.report)}</span>
			<span class="text-muted-foreground">
				<Timestamp value={pin.startedAt} />
			</span>
		</Pill>
	);
}

const CHANGES = 'pin-changes';
const PLURALS = new Intl.PluralRules('en-US');

/** How many inputs and cases changed since the pin; it opens the panel that lists them. */
export function PinChangesButton({ pin }: { pin: PinComparison }) {
	const count = pin.changes.length + pin.changed.length;
	return (
		<Show when={count > 0}>
			<PopoverButton
				id={CHANGES}
				label="Open what changed since the pin."
				class="flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs hover:bg-muted"
				trigger={
					<>
						{formatCount(count)}{' '}
						{PLURALS.select(count) === 'one' ? 'Change' : 'Changes'}
						<span class="icon-[lucide--chevron-down] max-h-lh text-muted-foreground" />
					</>
				}
			/>
		</Show>
	);
}

/**
 * The panel of what changed since the pin: each input with its pinned and its current value, then
 * each case that no verdict counts. It sits outside the summary line of its section.
 */
export function PinChangesPanel({ pin }: { pin: PinComparison }) {
	return (
		<Show when={pin.changes.length + pin.changed.length > 0}>
			<PopoverPanel id={CHANGES}>
				<div class="flex min-w-max flex-col items-start gap-2 text-xs whitespace-nowrap [&>details]:order-last [&>details]:w-full [&>details:only-child]:-mt-3 [&>details:last-of-type:not([open])]:-mb-3">
					<For each={pin.changes}>{change => <ChangeChip change={change} />}</For>
					<For each={pin.changed}>
						{id => (
							<Pill
								kind="Excluded"
								tone="caution"
								title="This case is missing from the pin or its definition has changed. Ascendo excludes it from all verdicts."
							>
								<span class="font-mono font-semibold">{id}</span>
							</Pill>
						)}
					</For>
				</div>
			</PopoverPanel>
		</Show>
	);
}

/** A changed input: its kind and its pinned value recede. Its current value stands out. */
function ChangeChip({ change }: { change: PinChange }) {
	switch (change.input) {
		case 'versions':
			return (
				<Pill
					kind={
						<span class="capitalize">
							{conditionLabel(change.condition)} {partLabel(change.part)}
						</span>
					}
					tone="neutral"
				>
					<InputShift from={change.from.join(', ')} to={change.to.join(', ')} />
				</Pill>
			);
		case 'setting':
			return Array.isArray(change.from) || Array.isArray(change.to) ? (
				<ListChange change={change} />
			) : (
				<Pill kind={<span class="font-mono">run.{change.key}</span>} tone="neutral">
					<InputShift from={change.from} to={change.to} />
				</Pill>
			);
		case 'plugin':
			return (
				<Pill
					kind="Plugin"
					tone="neutral"
					title="The plugin digest has changed since the pin."
				>
					<span class="font-mono font-semibold">{change.name}</span>
				</Pill>
			);
	}
}

function ListChange({ change: { key, from, to } }: { change: SettingChange }) {
	const setting = `run.${key}`;
	const label = key === 'allowedDomains' ? 'Allowed Domains' : setting;

	return (
		<details class="group/setting [&>summary]:-mx-3 [&_table]:mt-2">
			<summary
				class={cn(
					POPOVER_HEADING,
					'flex cursor-pointer *:shrink-0 list-none items-center gap-2 border-t select-none hover:bg-muted/60',
				)}
				title={setting}
			>
				<span class="icon-[lucide--chevron-right] text-muted-foreground group-open/setting:rotate-90" />
				{label}
			</summary>
			<table class="w-full text-xs whitespace-nowrap">
				<thead class="border-b">
					<tr class="h-7 text-center *:font-semibold">
						<th scope="col">Pin</th>
						<th scope="col">Current</th>
					</tr>
				</thead>
				<tbody>
					<tr class="align-top *:pt-2">
						<td class="border-r border-border/60 pr-2 text-muted-foreground">
							<ShiftValue value={from} />
						</td>
						<td class="pl-2">
							<ShiftValue value={to} />
						</td>
					</tr>
				</tbody>
			</table>
		</details>
	);
}

/** A pinned value, receding, then the current one, standing out. */
function InputShift({ from, to }: { from: JsonValue | undefined; to: JsonValue | undefined }) {
	return (
		<>
			<span class="text-muted-foreground">
				<ShiftValue value={from} />
			</span>
			<span class="icon-[lucide--arrow-right] text-muted-foreground" />
			<span class="font-semibold text-foreground">
				<ShiftValue value={to} />
			</span>
		</>
	);
}

function ShiftValue({ value }: { value: JsonValue | undefined }) {
	if (typeof value === 'undefined') return 'Default';
	return value === null ? <code>null</code> : <Value value={value} />;
}
