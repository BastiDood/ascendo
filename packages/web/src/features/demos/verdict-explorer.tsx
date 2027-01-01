import { formatChange } from '@ascendo/format';
import { Badge } from '@ascendo/ui/badge.tsx';
import { IntervalAxis, IntervalPlot } from '@ascendo/ui/interval.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { For, createMemo, createSignal } from 'solid-js';
import { cn } from 'tailwind-variants';

import { TabButton } from '#features/tab-button.tsx';

import { RangeField } from './range-field.tsx';

type Role = 'target' | 'canary';

// `@ascendo/runner` owns the threshold, the margins, and the stakes below (`score/verdict/`).
const DECISIVE = 40;
/** Each stake is one size of effect that the evidence looks for and its share of the evidence. */
const TARGET_STAKES = withSmallStakes([
	[0.3, 0.1],
	[0.6, 0.2],
	[0.9, 0.7],
]);
const CANARY_GAIN_STAKES = withSmallStakes([
	[0.4, 0.05],
	[0.7, 0.1],
	[0.9, 0.15],
	[1, 0.7],
]);
const CANARY_LOSS_STAKES = withSmallStakes([
	[0.25, 0.1],
	[0.6, 0.2],
	[0.95, 0.7],
]);

const TARGET = {
	margin: 0,
	pass: 'IMPROVED',
	above: TARGET_STAKES,
	below: TARGET_STAKES,
} as const;
const CANARY = {
	margin: 0.1,
	pass: 'SUSTAINED',
	above: CANARY_GAIN_STAKES,
	below: CANARY_LOSS_STAKES,
} as const;

const DOMAIN = { extent: 1 };
const NUMBER = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

interface VerdictExplorerProps {
	readonly role: Role;
	/** The Root Cases that the explorer starts with. */
	readonly cases: number;
	/** The limit of Attempts that the explorer starts with. */
	readonly attempts: number;
	/** The score change of each Run that the explorer starts with. */
	readonly change: number;
}

/**
 * How the evidence of one Role decides its Verdict. Sliders set the Root Cases, the limit of
 * Attempts, and the score change that every Run shows. The explorer follows `full`.
 */
export function VerdictExplorer(props: VerdictExplorerProps) {
	const [role, setRole] = createSignal(() => props.role);
	const [cases, setCases] = createSignal(() => props.cases);
	const [limit, setLimit] = createSignal(() => props.attempts);
	const [change, setChange] = createSignal(() => props.change);
	// A Canary passes without the Plugin. It has no score to gain.
	const shown = createMemo(() => (role() === 'canary' ? Math.min(0, change()) : change()));
	const criteria = createMemo(() => criteriaOf(role()));
	const reading = createMemo(() =>
		readingOf({ role: role(), cases: cases(), limit: limit(), change: shown() }),
	);
	return (
		<div class="not-prose @container space-y-4 rounded-lg border bg-card p-4 text-sm">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<fieldset class="flex gap-1 rounded-md border p-0.5">
					<legend class="sr-only">Role</legend>
					<For each={['target', 'canary'] as const}>
						{value => (
							<TabButton
								class="rounded-sm px-2.5 py-1 has-checked:bg-muted"
								name="role"
								value={value}
								checked={role() === value}
								onChange={() => {
									setRole(value);
								}}
							>
								<RoleLabel role={value}>
									{value === 'target' ? 'Target' : 'Canary'}
								</RoleLabel>
							</TabButton>
						)}
					</For>
				</fieldset>
				{() => {
					const { verdict } = reading();
					return (
						<Badge class={cn(VERDICT_TONE[verdict].mark, 'text-sm')}>{verdict}</Badge>
					);
				}}
			</div>
			<div class="grid gap-3 @lg:grid-cols-3">
				<RangeField
					label="Root Cases"
					min={1}
					max={60}
					step={1}
					value={cases}
					format={String}
					setValue={setCases}
				/>
				<RangeField
					label="Attempt Limit"
					min={3}
					max={10}
					step={1}
					value={limit}
					format={String}
					setValue={setLimit}
				/>
				<RangeField
					label="Score Change"
					min={-1}
					max={role() === 'canary' ? 0 : 1}
					step={0.01}
					value={shown}
					format={formatChange}
					setValue={setChange}
				/>
			</div>
			{() => {
				const { pass } = criteria();
				const { holds, regressed } = reading();
				return (
					<dl class="space-y-2 border-t pt-3">
						<EvidenceBar label={`Evidence for ${pass}`} value={holds} fill="bg-gain" />
						<EvidenceBar
							label="Evidence for REGRESSED"
							value={regressed}
							fill="bg-loss"
						/>
					</dl>
				);
			}}
			<div class="space-y-1 px-7 @lg:px-10">
				<IntervalAxis domain={DOMAIN} />
				{() => {
					// The plot reads its props once. This expression reads the signals and renders it anew.
					const { interval, verdict, measured } = reading();
					const { margin } = criteria();
					const { fill } = VERDICT_TONE[verdict];
					return (
						<IntervalPlot
							domain={DOMAIN}
							floor={-margin}
							change={measured === 0 ? { interval } : { estimate: shown(), interval }}
							fill={fill}
							confidence={0.95}
						/>
					);
				}}
			</div>
			<p class="text-muted-foreground" aria-live="polite">
				{summaryOf(reading(), limit())}
			</p>
		</div>
	);
}

/** Where the evidence stopped and what the Verdict says besides its name. */
function summaryOf({ verdict, attempts, withinMargin, measured }: Reading, limit: number) {
	const stop =
		verdict === 'INCONCLUSIVE'
			? `Attempt limit reached (${attempts} of ${limit}).`
			: `Ascendo stops after attempt ${attempts} of ${limit}.`;

	if (measured < attempts && measured > 0) {
		return `${stop} The last attempt skipped the baseline.`;
	}
	if (measured === 0) {
		return `${stop} The baseline was skipped. The interval has no point estimate.`;
	}
	return withinMargin ? `${stop} The loss is below the margin.` : stop;
}

/** One claim and its evidence. Its caller renders it anew when a value changes. */
function EvidenceBar({ label, value, fill }: { label: string; value: number; fill: string }) {
	return (
		<div class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
			<dt>{label}</dt>
			<dd class="font-mono tabular-nums">
				{value > 1000 ? 'Over 1,000' : NUMBER.format(value)} of {DECISIVE}
			</dd>
			<dd aria-hidden="true" class="col-span-full h-2 overflow-hidden rounded-sm bg-muted">
				<div
					class={cn('h-full rounded-sm', fill)}
					style={{ width: `${Math.min(100, (100 * value) / DECISIVE)}%` }}
				/>
			</dd>
		</div>
	);
}

interface Inputs {
	readonly role: Role;
	readonly cases: number;
	readonly limit: number;
	readonly change: number;
}

type Reading = ReturnType<typeof readingOf>;

/**
 * The Verdict of a Role whose Root Cases each hold one Case. Every Run shows the same `change`. The
 * first eligible `full` Verdict uses all results through Attempt 3.
 */
function readingOf({ role, cases, limit, change }: Inputs) {
	const { margin, pass, above, below } = criteriaOf(role);
	let attempts = 2;
	let holds = 1;
	let regressed = 1;
	while (attempts < limit && holds < DECISIVE && regressed < DECISIVE) {
		++attempts;
		const results = cases * attempts;
		holds = evidenceOf(above, (change + margin) / (1 - margin), results);
		regressed = evidenceOf(below, -change, results);
	}

	let verdict: 'IMPROVED' | 'SUSTAINED' | 'REGRESSED' | 'INCONCLUSIVE' = 'INCONCLUSIVE';
	if (regressed >= DECISIVE) verdict = 'REGRESSED';
	else if (holds >= DECISIVE) verdict = pass;

	const results = cases * attempts;
	// After an inconclusive comparison, the last Attempt alone can skip its Baseline.
	let measured = attempts;
	if (role === 'canary') {
		if (change === 0 || (attempts === 3 && verdict === 'SUSTAINED')) measured = 0;
		else if (verdict === 'SUSTAINED') --measured;
	}

	const observed = measured * cases;
	const missing = results - observed;
	regressed = lossAt(0);
	return {
		measured,
		verdict,
		attempts,
		holds,
		regressed,
		withinMargin: regressed >= DECISIVE && holds >= DECISIVE,
		// The interval holds every mean change that neither evidence rules out.
		interval: {
			lower: boundOf(-1, bound => evidenceOf(above, (change - bound) / (1 + bound), results)),
			upper: boundOf(1, lossAt),
		},
	};
	function lossAt(bound: number) {
		const gain = (bound - change) / (1 - bound);
		return evidenceOf(below, gain, observed, { missing, possible: gain - 1 / (1 - bound) });
	}
}

/** The evidence after `results` results that each gain `gain` for the claim. It starts at 1. */
function evidenceOf(
	stakes: readonly Stake[],
	gain: number,
	results: number,
	skipped?: { missing: number; possible: number },
) {
	return stakes.reduce((sum, [size, share]) => {
		let term = share * Math.max(0, 1 + size * gain) ** results;
		if (typeof skipped !== 'undefined') {
			term *= Math.max(0, 1 + size * skipped.possible) ** skipped.missing;
		}
		return sum + term;
	}, 0);
}

/** Bisects between `end`, which the evidence rules out, and the far end of the range of changes. */
function boundOf(end: -1 | 1, evidence: (bound: number) => number) {
	let ruledOut: number = end;
	let open = -ruledOut;
	for (let left = 20; left > 0; --left) {
		const middle = (ruledOut + open) / 2;
		if (evidence(middle) >= DECISIVE) ruledOut = middle;
		else open = middle;
	}

	return ruledOut;
}

type Stake = readonly [size: number, share: number];

/** One percent of the shares goes to six smaller stakes. Each one is half of the one before. */
function withSmallStakes(stakes: readonly [Stake, ...Stake[]]) {
	const all = stakes.map(([size, share]): Stake => [size, share * 0.99]);
	let [[size]] = stakes;
	let share = 0.01;
	for (let left = 6; left > 0; --left) {
		size /= 2;
		// The last one takes what is left so that the shares sum to 1.
		if (left > 1) share /= 2;
		all.push([size, share]);
	}

	return all;
}

function criteriaOf(role: Role) {
	switch (role) {
		case 'target':
			return TARGET;
		case 'canary':
			return CANARY;
	}
}
