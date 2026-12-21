import {
	conditionLabel,
	partLabel,
	shortReportId,
	type PinChange,
	type PinComparison,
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
						{count} {count === 1 ? 'Change' : 'Changes'}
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
					kind={`${conditionLabel(change.condition)} ${partLabel(change.part)}`}
					tone="neutral"
				>
					<InputShift from={change.from.join(', ')} to={change.to.join(', ')} />
				</Pill>
			);
		case 'setting':
			return (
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

/** A pinned value, receding, then the current one, standing out. */
function InputShift({ from, to }: { from: JsonValue; to: JsonValue }) {
	return (
		<>
			<span class="text-muted-foreground">
				<Value value={from} />
			</span>
			<span class="icon-[lucide--arrow-right] text-muted-foreground" />
			<span class="font-semibold">
				<Value value={to} />
			</span>
		</>
	);
}
