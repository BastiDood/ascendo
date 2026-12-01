import type { Report, Role, RunRecord } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { axisOf, type Axis } from '#html/client/ui/axis.ts';
import { DOT } from '#html/client/ui/charts.tsx';
import { armLabel, formatRate } from '#html/client/ui/format.ts';
import { Pill } from '#html/client/ui/pill.tsx';
import { At, Lines, Panel, type PlotColumn, type Scales } from '#html/client/ui/plot.tsx';

/** The rates of one arm of one role for each k, from 1 up to the fewest attempts of any of its cases. */
export interface Curves {
	readonly arm: RunRecord['arm'];
	/** The chance that at least one of k attempts passes: pass@k. */
	readonly any: readonly number[];
	/** The chance that every one of k attempts passes: pass^k. */
	readonly every: readonly number[];
}

/**
 * The curves of each role by the role, which never mix: a target must gain and a canary must hold. An
 * arm needs at least two attempts in every case of the role. With fewer, its two rates are both the
 * pass rate at k = 1, and tell nothing apart.
 */
export function curvesOf({ roles }: Report) {
	return new Map(
		roles.map(summary => {
			const curves: Curves[] = [];
			if ('baseline' in summary) {
				const { passAtK, passHatK } = summary.baseline;
				curves.push({ arm: 'baseline', any: passAtK, every: passHatK });
			}
			const { passAtK, passHatK } = summary.plugin;
			curves.push({ arm: 'plugin', any: passAtK, every: passHatK });
			return [summary.role, curves.filter(({ any }) => any.length >= 2)];
		}),
	);
}

/** The axis of k that the panels of every role share, so that the roles compare at a glance. */
export function kAxisOf(curves: ReadonlyMap<Role, readonly Curves[]>) {
	const depth = Math.max(
		...[...curves.values()].flatMap(list => list.map(({ any }) => any.length)),
	);
	return depth < 2 ? null : kAxis(depth);
}

/**
 * The axis of k: whole numbers from 1, about four of them, through the first one at or past the
 * depth, so that the ticks run evenly from one end of the axis to the other.
 */
function kAxis(depth: number) {
	const step = Math.ceil((depth - 1) / 4);
	const count = Math.ceil((depth - 1) / step) + 1;
	const ticks = Array.from({ length: count }, (_, index) => 1 + index * step);
	return { domain: [1, 1 + (count - 1) * step], ticks, format: String } satisfies Axis;
}

/** The pass@k and the pass^k of the arms of one role, one panel each, on the shared axis of k. */
export function RoleReliability({ curves, x }: { curves: readonly Curves[]; x: Axis }) {
	const y = axisOf({ min: 0, max: 1, count: 4, format: formatRate });
	return (
		<>
			<Panel
				title={
					<>
						Any Pass
						<PassAtK />
					</>
				}
				label="Any pass, pass at k: the chance that at least one of k attempts passes."
				x={x}
				y={y}
				xLabel={<K />}
				endLabels
				marks={scales => <CurveMarks scales={scales} curves={linesOf(curves, 'any')} />}
				columns={columnsOf(x, linesOf(curves, 'any'))}
			/>
			<Panel
				title={
					<>
						All Pass
						<PassHatK k={<mi>k</mi>} />
					</>
				}
				label="All pass, pass to the k: the chance that all k attempts pass."
				x={x}
				y={y}
				xLabel={<K />}
				endLabels
				marks={scales => <CurveMarks scales={scales} curves={linesOf(curves, 'every')} />}
				columns={columnsOf(x, linesOf(curves, 'every'))}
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

/**
 * Each line with its dots, and its last rate beside its end. Two ends that would overlap move apart,
 * the control below the treatment.
 */
function CurveMarks({ scales, curves }: { scales: Scales; curves: readonly Line[] }) {
	const plotted = curves.map(({ arm, rates }) => {
		const points = rates.map((rate, index) => ({ k: index + 1, rate }));
		return { arm, points, end: points.at(-1) };
	});
	const ends = plotted.flatMap(({ end }) =>
		typeof end === 'undefined' ? [] : [{ k: end.k, top: scales.y(end.rate) }],
	);
	const [first, second] = ends;
	// Two labels closer than a twentieth of the height would overlap.
	const crowded =
		typeof first !== 'undefined' &&
		typeof second !== 'undefined' &&
		first.k === second.k &&
		Math.abs(first.top - second.top) < 5;
	return (
		<>
			<Lines
				lines={plotted.map(({ arm, points }) => ({
					points: points.map(({ k, rate }) => [scales.x(k), scales.y(rate)] as const),
					class: arm === 'plugin' ? 'stroke-foreground' : 'stroke-muted-foreground',
				}))}
			/>
			{plotted.flatMap(({ arm, points }) =>
				points.map(({ k, rate }) => (
					<At left={scales.x(k)} top={scales.y(rate)} class={armDot(arm)} />
				)),
			)}
			{plotted.map(({ arm, end }) =>
				typeof end === 'undefined' ? null : (
					<span
						class={`absolute ml-2.5 -translate-y-1/2 font-medium ${crowded ? nudgeOf(arm) : ''}`}
						style={{ left: `${scales.x(end.k)}%`, top: `${scales.y(end.rate)}%` }}
					>
						{formatRate(end.rate)}
					</span>
				),
			)}
		</>
	);
}

/** The dot of an arm, as `DOT` draws it: hollow for the control, solid for the treatment. */
function armDot(arm: RunRecord['arm']) {
	switch (arm) {
		case 'baseline':
			return DOT.reference;
		case 'plugin':
			return `${DOT.subject} ring-2 ring-card`;
	}
}

/** Where the label of an end moves when it would overlap the other: the control goes below. */
function nudgeOf(arm: RunRecord['arm']) {
	switch (arm) {
		case 'baseline':
			return 'mt-2';
		case 'plugin':
			return '-mt-2';
	}
}

/** One rate of each arm as a line. */
function linesOf(curves: readonly Curves[], rate: 'any' | 'every') {
	return curves.map(curve => ({ arm: curve.arm, rates: curve[rate] }));
}

/** Each value of k on the axis, with the card of the rate of every line at it. */
function columnsOf({ domain: [low, high] }: Axis, curves: readonly Line[]) {
	return Array.from({ length: high - low + 1 }, (_, index) => {
		const k = low + index;
		const rates = curves.flatMap(({ arm, rates: values }) => {
			const rate = values[k - 1];
			return typeof rate === 'undefined' ? [] : [{ arm, rate }];
		});
		return {
			x: k,
			label: `k = ${k}: ${rates.map(({ arm, rate }) => `${armLabel(arm)} ${formatRate(rate)}`).join(', ')}.`,
			card: (
				<span class="flex flex-col gap-1.5">
					<math class="text-muted-foreground">
						<mi>k</mi>
						<mo>=</mo>
						<mn>{k}</mn>
					</math>
					<span class="grid grid-cols-[auto_auto_auto] items-center gap-x-2 gap-y-1">
						{rates.map(({ arm, rate }) => (
							<>
								<span class={arm === 'plugin' ? DOT.subject : DOT.reference} />
								<span>{armLabel(arm)}</span>
								<span class="text-right font-medium">{formatRate(rate)}</span>
							</>
						))}
					</span>
				</span>
			),
		} satisfies PlotColumn;
	});
}

/**
 * What a folded role says of its reliability: pass^k of each arm at the deepest k that both reached,
 * the strictest rate that the arms share.
 */
export function AllPassPreview({ curves }: { curves: readonly Curves[] }) {
	const k = Math.min(...curves.map(({ every }) => every.length));
	const rates = curves.flatMap(({ arm, every }) => {
		const rate = every[k - 1];
		return typeof rate === 'undefined' ? [] : [{ arm, rate }];
	});
	return rates.length === 0 ? null : (
		<Pill
			kind={<PassHatK k={<mn>{k}</mn>} />}
			tone="neutral"
			title={`The chance that all ${k} attempts pass.`}
		>
			{rates.map(({ arm, rate }, index) => (
				<>
					{index === 0 ? null : <span class="text-muted-foreground">→</span>}
					<span
						class={
							arm === 'plugin'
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

/** The pass^k, with k as a letter or as a number. */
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

interface Line {
	readonly arm: RunRecord['arm'];
	readonly rates: readonly number[];
}
