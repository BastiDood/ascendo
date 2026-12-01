import { shortReportId, type PinChange, type PinComparison, type RoleVerdict } from '@ascendo/core';
import type { JsonValue } from 'type-fest';

import { Island } from '#html/client/island.tsx';
import { Pill } from '#html/client/ui/pill.tsx';
import { Value } from '#html/client/ui/value.tsx';

import type { Domain } from './domain.ts';
import { FacetedVerdictTable, VerdictBadges, type ArmVerdict, type RoleFacet } from './index.tsx';

/** The pinned report and when it started. */
export function PinIdentity({ pin }: { pin: PinComparison }) {
	return (
		<Pill kind="Pin" tone="neutral">
			<span class="font-mono font-semibold">{shortReportId(pin.report)}</span>
			<span class="text-muted-foreground">
				<Island name="dateTime" props={{ value: pin.startedAt }} />
			</span>
		</Pill>
	);
}

/** What the folded pin section summarizes: its verdicts, and how many inputs changed. */
export function PinSummary({ pin }: { pin: PinComparison }) {
	const { length: changes } = pin.changes;
	return (
		<>
			<VerdictBadges verdicts={pin.plugin} />
			{changes === 0 ? null : (
				<span class="text-muted-foreground">
					{changes} {changes === 1 ? 'Changed Input' : 'Changed Inputs'}
				</span>
			)}
		</>
	);
}

interface PinComparisonTableProps {
	readonly pin: PinComparison;
	/** The control arm against the pinned control arm; empty without a control. */
	readonly control: readonly RoleVerdict[];
	readonly domain: Domain;
	/** Whether the table carries the key of the marks, as the first table of the page does. */
	readonly keyed: boolean;
}

/** What changed since the pin, then each role against the pin: the control first, then the treatment. */
export function PinComparisonTable({ pin, control, domain, keyed }: PinComparisonTableProps) {
	const facets = pin.plugin.map(
		treatment =>
			({
				role: treatment.role,
				arms: [
					...control
						.filter(({ role }) => role === treatment.role)
						.map(verdict => ({ arm: 'baseline', verdict }) satisfies ArmVerdict),
					{ arm: 'plugin', verdict: treatment } satisfies ArmVerdict,
				],
			}) satisfies RoleFacet,
	);
	return (
		<>
			{pin.changes.length + pin.changed.length === 0 ? null : (
				<div class="mb-3 flex flex-wrap items-center gap-2 text-xs">
					<span class="mr-1 text-muted-foreground">Changes</span>
					{pin.changes.map(change => (
						<ChangeChip change={change} />
					))}
					{pin.changed.map(id => (
						<Pill
							kind="Excluded"
							tone="caution"
							title="The pin does not hold this case or its definition changed. No verdict counts it."
						>
							<span class="font-mono font-semibold">{id}</span>
						</Pill>
					))}
				</div>
			)}
			<FacetedVerdictTable
				idPrefix="pin"
				facets={facets}
				domain={domain}
				means="Pinned → Current"
				keyed={keyed}
			/>
		</>
	);
}

/** A changed input: its kind and its pinned value recede, and its current value stands out. */
function ChangeChip({ change }: { change: PinChange }) {
	switch (change.input) {
		case 'harness':
			return (
				<Pill kind="Harness" tone="neutral">
					<InputShift from={change.from} to={change.to} />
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
