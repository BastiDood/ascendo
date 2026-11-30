import {
	shortReportId,
	type PinChange,
	type PinComparison,
	type FullPinComparison,
} from '@ascendo/core';
import type { JSX } from '@solidjs/web';
import type { JsonValue } from 'type-fest';

import { formatDate } from './ui/format.ts';
import { Value } from './ui/value.tsx';
import { roleTitle, VerdictBadges, VerdictTable, type Domain } from './verdicts/index.tsx';

/** Every verdict against the pin: the treatment, and the control of a `full` report. */
export function pinVerdictsOf(pin: PinComparison | FullPinComparison | undefined) {
	if (typeof pin === 'undefined') return [];
	return 'baseline' in pin ? [...pin.plugin, ...pin.baseline] : pin.plugin;
}

/** The pinned report and when it started. */
export function PinIdentity({ pin }: { pin: PinComparison }) {
	return (
		<Pill kind="Pin" tone="neutral" title="">
			<span class="font-mono font-semibold">{shortReportId(pin.report)}</span>
			<span class="text-muted-foreground">{formatDate(pin.startedAt)}</span>
		</Pill>
	);
}

/** What the folded pin section summarizes: its verdicts, and how many inputs changed. */
export function PinSummary({ pin }: { pin: PinComparison }) {
	return (
		<>
			<VerdictBadges verdicts={pin.plugin} />
			<span class="text-muted-foreground">{pin.changes.length} Changed Inputs</span>
		</>
	);
}

/** What changed since the pin, then each role against the pin: the control first, then the treatment. */
export function PinComparisonTable({
	pin,
	domain,
	keyed,
}: {
	pin: PinComparison | FullPinComparison;
	domain: Domain;
	/** Whether the table carries the key of the marks, as the first table of the page does. */
	keyed: boolean;
}) {
	const control = 'baseline' in pin ? pin.baseline : [];
	const rows = pin.plugin.flatMap(treatment => {
		const reference = control.find(({ role }) => role === treatment.role);
		const label = roleTitle(treatment);
		const current = {
			id: `pin-plugin-${treatment.role}`,
			label,
			arm: 'Treatment',
			verdict: treatment,
		};
		return typeof reference === 'undefined'
			? [current]
			: [
					{
						id: `pin-baseline-${reference.role}`,
						label,
						arm: 'Control',
						verdict: reference,
					},
					current,
				];
	});
	return (
		<>
			<div class="mb-3 flex flex-wrap items-center gap-2 text-xs">
				<span class="mr-1 text-muted-foreground">Changes</span>
				{pin.changes.map(change => (
					<ChangeChip change={change} />
				))}
				{pin.changed.map(id => (
					<Pill
						kind="Redefined"
						tone="caution"
						title="Its definition changed since the pin. No verdict counts it."
					>
						<span class="font-mono font-semibold">{id}</span>
					</Pill>
				))}
			</div>
			<VerdictTable rows={rows} domain={domain} means="Pinned → Current" keyed={keyed} />
		</>
	);
}

/** A changed input: its kind and its pinned value recede, and its current value stands out. */
function ChangeChip({ change }: { change: PinChange }) {
	switch (change.input) {
		case 'harness':
			return (
				<Pill kind="Harness" tone="neutral" title="">
					<Shift from={change.from} to={change.to} />
				</Pill>
			);
		case 'setting':
			return (
				<Pill
					kind={<span class="font-mono">run.{change.key}</span>}
					tone="neutral"
					title=""
				>
					<Shift from={change.from} to={change.to} />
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

const PILL_TONE = {
	neutral: { pill: 'border-border', kind: 'border-border bg-muted text-muted-foreground' },
	caution: {
		pill: 'border-amber-600/35 dark:border-amber-400/40',
		kind: 'border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300',
	},
};

interface PillProps {
	readonly kind: JSX.Element;
	readonly tone: keyof typeof PILL_TONE;
	readonly title: string;
	readonly children: JSX.Element;
}

/** A badge in two segments: its kind on a shaded segment, then its value after a divider. */
function Pill({ kind, tone, title, children }: PillProps) {
	const { pill, kind: shade } = PILL_TONE[tone];
	return (
		<span
			class={`inline-flex h-7 items-stretch overflow-hidden rounded-md border whitespace-nowrap ${pill}`}
			title={title}
		>
			<span class={`flex items-center border-r px-2 ${shade}`}>{kind}</span>
			<span class="flex items-center gap-1.5 px-2">{children}</span>
		</span>
	);
}

/** A pinned value, receding, then the current one, standing out. */
function Shift({ from, to }: { from: JsonValue; to: JsonValue }) {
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
