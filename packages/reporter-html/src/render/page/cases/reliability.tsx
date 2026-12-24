import { formatRate } from '@ascendo/format';
import { conditionLabel, type Report, type Role, type RunRecord } from '@ascendo/reporter';
import { axisOf } from '@ascendo/ui/axis.ts';
import { RATE_GRID } from '@ascendo/ui/charts.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { PassHatK, type Reliability } from '@ascendo/ui/role-reliability.tsx';
import { max, min } from 'd3-array';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

const rateStyle = tv({
	variants: {
		condition: {
			baseline: 'justify-self-end text-muted-foreground',
			plugin: 'justify-self-start font-semibold text-foreground only:col-start-3',
		},
	},
});

/**
 * The curves of each role by the role, which never mix: a target must gain and a canary must hold. A
 * condition needs at least two attempts in every case of the role. With fewer, its two rates are both the
 * pass rate at k = 1 and tell nothing apart.
 */
export function curvesOf({ roles }: Report) {
	return new Map(
		roles.values().map(summary => {
			const curves = (['baseline', 'plugin'] as const).values().map(condition => {
				const { passAtK, passHatK } = summary[condition];
				return {
					condition,
					label: conditionLabel(condition),
					any: passAtK,
					every: passHatK,
				} satisfies Reliability;
			});
			return [summary.role, curves.filter(({ any }) => any.length >= 2).toArray()];
		}),
	);
}

export type KAxis = ReturnType<typeof kAxisOf>;

/** The axis of k of one role, which both of its conditions share. */
export function kAxisOf(curves: readonly Reliability[]) {
	const depth = max(curves, ({ any }) => any.length) ?? 0;
	return depth < 2 ? null : kAxis(depth);
}

/** Why the curves of a role end before the runs that its waves planned: runs that errored. */
export interface Shortfall {
	readonly errored: number;
	/** The deepest k of pass^k that every condition of the role reaches. */
	readonly depth: number;
	readonly planned: number;
}

/**
 * The errored runs of a role whose curves end before its planned runs. They are absent when the
 * curves reach the planned runs. They are also absent when no run errored because a stop explains
 * itself.
 */
export function shortfallOf(
	{ verdicts, cases, runs }: Report,
	role: Role,
	curves: readonly Reliability[],
) {
	const verdict = verdicts.find(({ role: verdictRole }) => verdictRole === role);
	const planned = verdict?.waves?.runs;
	const depth = min(curves, ({ every }) => every.length);
	if (typeof planned === 'undefined' || typeof depth === 'undefined' || depth >= planned) return;

	const members = new Set(
		cases.reduce<string[]>((ids, { id, role: caseRole }) => {
			if (caseRole === role) ids.push(id);
			return ids;
		}, []),
	);
	const { length: errored } = runs.filter(
		run => run.status === 'errored' && members.has(run.case),
	);
	if (errored === 0) return;

	return { errored, depth, planned } satisfies Shortfall;
}

/**
 * The axis of k. Up to a depth of 11, every k from 1 to the depth gets a tick because k only takes
 * whole values. A deeper axis widens to about five round steps, such as 0 to 30 by 5.
 */
function kAxis(depth: number) {
	return axisOf({ min: 1, max: depth, count: depth <= 11 ? depth - 1 : 5, format: String });
}

/** The rate of one condition at one k. */
interface ConditionRate {
	readonly condition: RunRecord['condition'];
	readonly rate: number;
}

/**
 * What a folded role says of its reliability: pass^k of each condition at the deepest k that both reached,
 * the strictest rate that the conditions share.
 */
export function AllPassPreview({ curves }: { curves: readonly Reliability[] }) {
	const k = min(curves, ({ every }) => every.length) ?? 0;
	const rates = curves.reduce<ConditionRate[]>((reached, { condition, every }) => {
		const rate = every[k - 1];
		if (typeof rate === 'number') reached.push({ condition, rate });
		return reached;
	}, []);
	return (
		<Show when={rates.length > 0}>
			<Pill
				kind={<PassHatK k={<mn>{k}</mn>} />}
				tone="neutral"
				title={`The chance that all ${k} attempts pass.`}
			>
				<span class={cn('comparison-values', RATE_GRID)}>
					<For each={rates}>
						{({ condition, rate }, index) => (
							<>
								<Show when={index() !== 0}>
									<span class="justify-self-center text-muted-foreground">
										{'→'}
									</span>
								</Show>
								<span class={rateStyle({ condition })}>{formatRate(rate)}</span>
							</>
						)}
					</For>
				</span>
			</Pill>
		</Show>
	);
}
