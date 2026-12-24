import { formatCount } from '@ascendo/format';
import {
	conditionLabel,
	partLabel,
	shortReportId,
	type PinChange,
	type PinComparison,
	type SettingChange,
} from '@ascendo/reporter';
import { Pill } from '@ascendo/ui/pill.tsx';
import { PopoverButton, PopoverPanel } from '@ascendo/ui/popover.tsx';
import { Value } from '@ascendo/ui/value.tsx';
import { For, Show } from 'solid-js';
import type { JsonValue } from 'type-fest';

import { DateTime } from '#render/page/date-time.tsx';

/** The pinned report and when it started. */
export function PinIdentity({ pin }: { pin: PinComparison }) {
	return (
		<Pill kind="Pin" tone="neutral">
			<span class="font-mono font-semibold">{shortReportId(pin.report)}</span>
			<span class="text-muted-foreground">
				<DateTime value={pin.startedAt} />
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
			<PopoverPanel id={CHANGES} class="max-w-lg">
				<div class="flex flex-wrap items-center gap-2 text-xs">
					<For each={pin.changes}>{change => <ChangeChip change={change} />}</For>
					<For each={pin.changed}>
						{id => (
							<Pill
								kind="Excluded"
								tone="caution"
								title="The pin does not hold this case or its definition changed. No verdict counts it."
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
				<Pill kind="Plugin" tone="neutral" title="Its digest changed since the pin.">
					<span class="font-mono font-semibold">{change.name}</span>
				</Pill>
			);
	}
}

function ListChange({ change: { key, from, to } }: { change: SettingChange }) {
	const setting = `run.${key}`;
	const label = key === 'allowedDomains' ? 'Allowed Domains' : setting;

	return (
		<details class="group/setting order-last min-w-0 basis-full rounded-md border wrap-anywhere">
			<summary class="flex min-h-8 cursor-pointer list-none flex-wrap items-center gap-2 bg-muted/40 px-2 py-1 text-muted-foreground select-none hover:bg-muted/60">
				<span class="flex w-4 shrink-0">
					<span class="icon-[lucide--chevron-right] group-open/setting:hidden" />
					<span class="hidden icon-[lucide--chevron-down] group-open/setting:inline-block" />
				</span>
				<span class="min-w-0 font-semibold text-foreground" title={setting}>
					{label}
				</span>
				<span class="ml-auto flex">
					<Pill compact kind="Count" tone="neutral">
						<InputShift
							from={Array.isArray(from) ? formatCount(from.length) : from}
							to={Array.isArray(to) ? formatCount(to.length) : to}
						/>
					</Pill>
				</span>
			</summary>
			<div class="grid grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)] items-start gap-x-3 gap-y-2 border-t p-3">
				<span class="text-muted-foreground">Pin</span>
				<span aria-hidden="true" class="row-span-2 self-stretch bg-border" />
				<span class="text-muted-foreground">Current</span>
				<InputShift from={from} to={to} columns />
			</div>
		</details>
	);
}

/** A pinned value, receding, then the current one, standing out. */
function InputShift({
	from,
	to,
	columns,
}: {
	from: JsonValue | undefined;
	to: JsonValue | undefined;
	columns?: boolean;
}) {
	return (
		<>
			<span class="text-muted-foreground">
				<ShiftValue value={from} />
			</span>
			<Show when={columns !== true}>
				<span class="icon-[lucide--arrow-right] text-muted-foreground" />
			</Show>
			<span class="font-semibold text-foreground">
				<ShiftValue value={to} />
			</span>
		</>
	);
}

function ShiftValue({ value }: { value: JsonValue | undefined }) {
	if (typeof value === 'undefined') return 'Default';
	if (value === null) return <code>null</code>;
	return Array.isArray(value) && value.length === 0 ? <code>[]</code> : <Value value={value} />;
}
