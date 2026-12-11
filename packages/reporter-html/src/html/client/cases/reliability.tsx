import { conditionLabel, type Report, type Role, type RunRecord } from '@ascendo/core';
import { formatRate } from '@ascendo/format';
import { axisOf, type Axis } from '@ascendo/ui/axis.ts';
import { CurvePlot } from '@ascendo/ui/curve-plot.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import type { JSX } from '@solidjs/web';
import { max, min } from 'd3-array';

/** The rates of one condition of one role for each k from 1 up to the fewest attempts of any of its cases. */
export interface Curves {
	readonly condition: RunRecord['condition'];
	/** The chance that at least one of k attempts passes: pass@k. */
	readonly any: readonly number[];
	/** The chance that every one of k attempts passes: pass^k. */
	readonly every: readonly number[];
}

/**
 * The curves of each role by the role, which never mix: a target must gain and a canary must hold. An
 * condition needs at least two attempts in every case of the role. With fewer, its two rates are both the
 * pass rate at k = 1 and tell nothing apart.
 */
export function curvesOf({ roles }: Report) {
	return new Map(
		roles.map(summary => {
			const curves = (['baseline', 'plugin'] as const).map(condition => {
				const { passAtK, passHatK } = summary[condition];
				return { condition, any: passAtK, every: passHatK } satisfies Curves;
			});
			return [summary.role, curves.filter(({ any }) => any.length >= 2)];
		}),
	);
}

/** The axis of k of one role, which both of its conditions share. */
export function kAxisOf(curves: readonly Curves[]) {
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
	curves: readonly Curves[],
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

/** The pass@k and the pass^k of the conditions of one role in one panel each. The panels share the axis of k. */
export function RoleReliability({ curves, x }: { curves: readonly Curves[]; x: Axis }) {
	return (
		<>
			<CurvePlot
				title={
					<>
						Any Pass
						<PassAtK />
					</>
				}
				label="Any pass, pass at k: the chance that at least one of k attempts passes."
				x={x}
				xLabel={<K />}
				curves={linesOf(curves, 'any')}
			/>
			<CurvePlot
				title={
					<>
						All Pass
						<PassHatK k={<mi>k</mi>} />
					</>
				}
				label="All pass, pass to the k: the chance that all k attempts pass."
				x={x}
				xLabel={<K />}
				curves={linesOf(curves, 'every')}
			/>
		</>
	);
}

function PassAtK() {
	return (
		<math class="text-muted-foreground">
			<mi>pass</mi>
			<mo>@</mo>
			<mi>k</mi>
		</math>
	);
}

function K() {
	return (
		<math>
			<mi>k</mi>
		</math>
	);
}

/** One rate of each condition as a line. */
function linesOf(curves: readonly Curves[], rate: 'any' | 'every') {
	return curves.map(curve => ({
		condition: curve.condition,
		label: conditionLabel(curve.condition),
		rates: curve[rate],
	}));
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
export function AllPassPreview({ curves }: { curves: readonly Curves[] }) {
	const k = min(curves, ({ every }) => every.length) ?? 0;
	const rates = curves.reduce<ConditionRate[]>((reached, { condition, every }) => {
		const rate = every[k - 1];
		if (typeof rate === 'number') reached.push({ condition, rate });
		return reached;
	}, []);
	return rates.length === 0 ? null : (
		<Pill
			kind={<PassHatK k={<mn>{k}</mn>} />}
			tone="neutral"
			title={`The chance that all ${k} attempts pass.`}
		>
			{rates.map(({ condition, rate }, index) => (
				<>
					{index === 0 ? null : <span class="text-muted-foreground">{'→'}</span>}
					<span
						class={
							condition === 'plugin'
								? 'font-semibold text-foreground'
								: 'text-muted-foreground'
						}
					>
						{formatRate(rate)}
					</span>
				</>
			))}
		</Pill>
	);
}

/** The pass^k. It shows k as a letter or as a number. */
function PassHatK({ k }: { k: JSX.Element }) {
	return (
		<math class="text-muted-foreground">
			<msup>
				<mi>pass</mi>
				{k}
			</msup>
		</math>
	);
}
