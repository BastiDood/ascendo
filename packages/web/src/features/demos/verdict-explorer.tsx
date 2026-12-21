import { formatChange, formatRate } from '@ascendo/format';
import { Badge } from '@ascendo/ui/badge.tsx';
import { IntervalAxis, IntervalPlot } from '@ascendo/ui/interval.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { For, createMemo, createSignal } from 'solid-js';
import { cn } from 'tailwind-variants';

import { TabButton } from '#features/tab-button.tsx';

import { RangeField } from './range-field.tsx';

type Role = 'target' | 'canary';

const TARGET = { margin: 0, pass: 'IMPROVED', means: 'improves' } as const;
const CANARY = { margin: 0.1, pass: 'SUSTAINED', means: 'holds' } as const;

/** The plot spans this window of changes. A change past it sits at its edge. */
const DOMAIN = { extent: 0.5 };

/** The ratio of `detectable` to the longer half of the interval: 1 + z(0.8) / z(0.975). */
const DETECTABLE_RATIO = 1 + 0.8416212335729143 / 1.959963984540054;

interface VerdictExplorerProps {
	readonly role: Role;
	/** The mean difference that the explorer starts with. */
	readonly estimate: number;
	/** The half width of the interval that the explorer starts with. */
	readonly half: number;
}

/**
 * The Verdict of one Role as its interval moves. Sliders set the mean difference and the width of
 * the interval. The plot marks no change and the floor of the Role. The badge shows the Verdict.
 */
export function VerdictExplorer(props: VerdictExplorerProps) {
	const [role, setRole] = createSignal(() => props.role);
	const [estimate, setEstimate] = createSignal(() => props.estimate);
	const [half, setHalf] = createSignal(() => props.half);
	const lower = createMemo(() => Math.max(-1, estimate() - half()));
	const upper = createMemo(() => Math.min(1, estimate() + half()));
	const criteria = createMemo(() => criteriaOf(role()));
	const description = createMemo(() => {
		const { means } = criteria();
		return `A ${role()} ${means} when the whole interval lies above`;
	});
	const floor = createMemo(() => {
		const { margin } = criteria();
		return -margin;
	});
	const verdict = createMemo(() => verdictOf(criteria(), lower(), upper()));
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
				<Badge class={cn(VERDICT_TONE[verdict()].mark, 'text-sm')}>{verdict()}</Badge>
			</div>
			<p class="text-muted-foreground">
				{description()}{' '}
				<span class="font-mono text-foreground">{formatChange(floor())}</span>.
			</p>
			<div class="space-y-1 px-7 @lg:px-10">
				<IntervalAxis domain={DOMAIN} />
				{() => {
					// The plot reads its props once. This expression reads the signals and renders it anew.
					const mean = estimate();
					const interval = { lower: lower(), upper: upper() };
					const { fill } = VERDICT_TONE[verdict()];
					return (
						<IntervalPlot
							domain={DOMAIN}
							floor={floor()}
							interval={interval}
							estimate={mean}
							fill={fill}
							confidence={0.95}
						/>
					);
				}}
			</div>
			<div class="grid gap-3 @lg:grid-cols-2">
				<RangeField
					label="Mean Difference"
					min={-0.4}
					max={0.4}
					step={0.01}
					value={estimate}
					format={formatChange}
					setValue={setEstimate}
				/>
				<RangeField
					label="Half Width"
					min={0.02}
					max={0.4}
					step={0.01}
					value={half}
					format={formatRate}
					setValue={setHalf}
				/>
			</div>
			<p class="text-muted-foreground">
				The interval runs from{' '}
				<span class="font-mono text-foreground">{formatChange(lower())}</span> to{' '}
				<span class="font-mono text-foreground">{formatChange(upper())}</span>. The suite
				would catch a true effect of{' '}
				<span class="font-mono text-foreground">
					{formatRate(half() * DETECTABLE_RATIO)}
				</span>{' '}
				past the floor 80% of the time.
			</p>
		</div>
	);
}

/** The Verdict of a Role from its 95% interval `[lower, upper]`. */
function verdictOf({ margin, pass }: typeof TARGET | typeof CANARY, lower: number, upper: number) {
	if (lower > -margin) return pass;
	return upper < -margin ? 'REGRESSED' : 'INCONCLUSIVE';
}

function criteriaOf(role: Role) {
	switch (role) {
		case 'target':
			return TARGET;
		case 'canary':
			return CANARY;
	}
}
