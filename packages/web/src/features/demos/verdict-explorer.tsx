import { formatChange, formatRate } from '@ascendo/format';
import { IntervalAxis, IntervalPlot } from '@ascendo/ui/interval.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { createMemo, createSignal } from 'solid-js';
import { cn } from 'tailwind-variants';

/** The margin of each Role, the Verdict that it earns when its question has the answer yes, and what that Verdict says. */
const ROLES = {
	target: { margin: 0, pass: 'IMPROVED', means: 'improves' },
	canary: { margin: 0.1, pass: 'SUSTAINED', means: 'holds' },
} as const;

type Role = keyof typeof ROLES;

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
export function VerdictExplorer({
	role: initialRole,
	estimate: initialEstimate,
	half: initialHalf,
}: VerdictExplorerProps) {
	const [role, setRole] = createSignal(initialRole);
	const [estimate, setEstimate] = createSignal(initialEstimate);
	const [half, setHalf] = createSignal(initialHalf);
	const lower = createMemo(() => Math.max(-1, estimate() - half()));
	const upper = createMemo(() => Math.min(1, estimate() + half()));
	const verdict = createMemo(() => verdictOf(role(), lower(), upper()));
	return (
		<div class="not-prose space-y-4 rounded-lg border bg-card p-4 text-sm">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<fieldset class="flex gap-1 rounded-md border p-0.5">
					<legend class="sr-only">Role</legend>
					{(['target', 'canary'] as const).map(value => (
						<label class="cursor-pointer rounded-sm px-2.5 py-1 text-muted-foreground has-checked:bg-muted has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-ring">
							<input
								type="radio"
								name="role"
								value={value}
								checked={role() === value}
								onChange={() => {
									setRole(value);
								}}
								class="sr-only"
							/>
							<RoleLabel role={value}>
								{value === 'target' ? 'Target' : 'Canary'}
							</RoleLabel>
						</label>
					))}
				</fieldset>
				<span class={cn(VERDICT_TONE[verdict()].mark, 'text-sm')}>{verdict()}</span>
			</div>
			<p class="text-muted-foreground">
				A {role()} {ROLES[role()].means} when the whole interval lies above{' '}
				<span class="font-mono text-foreground">{formatChange(-ROLES[role()].margin)}</span>
				.
			</p>
			<div class="space-y-1 overflow-x-auto px-10">
				<IntervalAxis domain={DOMAIN} />
				{() => {
					// The plot reads its props once. This expression reads the signals and renders it anew.
					const floor = -ROLES[role()].margin;
					const interval = { lower: lower(), upper: upper() };
					const { fill } = VERDICT_TONE[verdict()];
					return (
						<IntervalPlot
							domain={DOMAIN}
							floor={floor}
							interval={interval}
							estimate={estimate()}
							fill={fill}
							confidence={0.95}
						/>
					);
				}}
			</div>
			<div class="grid gap-3 sm:grid-cols-2">
				<label class="grid gap-1">
					<span class="flex justify-between">
						Mean Difference <span class="font-mono">{formatChange(estimate())}</span>
					</span>
					<input
						type="range"
						min="-0.4"
						max="0.4"
						step="0.01"
						value={estimate()}
						onInput={({ currentTarget }) => {
							setEstimate(currentTarget.valueAsNumber);
						}}
						class="accent-foreground"
					/>
				</label>
				<label class="grid gap-1">
					<span class="flex justify-between">
						Half Width <span class="font-mono">{formatRate(half())}</span>
					</span>
					<input
						type="range"
						min="0.02"
						max="0.4"
						step="0.01"
						value={half()}
						onInput={({ currentTarget }) => {
							setHalf(currentTarget.valueAsNumber);
						}}
						class="accent-foreground"
					/>
				</label>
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
function verdictOf(role: Role, lower: number, upper: number) {
	const { margin, pass } = ROLES[role];
	if (lower > -margin) return pass;
	return upper < -margin ? 'REGRESSED' : 'INCONCLUSIVE';
}
