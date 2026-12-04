import type { JSX } from '@solidjs/web';
import { max } from 'd3-array';

import { axisOf } from '#html/client/ui/axis.ts';
import { changeText } from '#html/client/ui/charts.tsx';
import { formatChange, formatDollars, formatRate } from '#html/client/ui/format.ts';
import { At, Panel } from '#html/client/ui/plot.tsx';

import { formatDollarChange, meanCostOf } from './cost.ts';
import type { CaseRow } from './runs.ts';

/** Each case of a role whose conditions both have a mean score and a mean cost of an attempt. */
export function shiftsOf(rows: readonly CaseRow[]) {
	return rows.flatMap(({ summary, runs, baseline }) => {
		if (typeof baseline === 'undefined') return [];

		const { mean: pluginScore } = summary.plugin.summary;
		const { mean: baselineScore } = baseline.result.summary;
		const pluginCost = meanCostOf(runs);
		const baselineCost = meanCostOf(baseline.runs);
		return typeof pluginScore === 'undefined' ||
			typeof baselineScore === 'undefined' ||
			pluginCost === null ||
			baselineCost === null
			? []
			: [
					{
						id: summary.id,
						baseline: { score: baselineScore, cost: baselineCost },
						plugin: { score: pluginScore, cost: pluginCost },
					} satisfies Shift,
				];
	});
}

/**
 * One dot per case of a role: right costs more with the plugin, and up scores higher. The corners
 * name what each quadrant means.
 */
export function ShiftPlot({ shifts }: { shifts: readonly Shift[] }) {
	const changes = shifts.map(shift => ({
		shift,
		score: shift.plugin.score - shift.baseline.score,
		cost: shift.plugin.cost - shift.baseline.cost,
	}));
	// No change sits in the middle, and the axes reach at least two cents and ten points, so that
	// their ticks fall on whole cents.
	const cost = Math.max(0.02, max(changes, ({ cost }) => Math.abs(cost)) ?? 0);
	const score = Math.max(0.1, max(changes, ({ score }) => Math.abs(score)) ?? 0);
	const x = axisOf({ min: -cost, max: cost, count: 4, format: formatDollarChange });
	const y = axisOf({ min: -score, max: score, count: 4, format: formatChange });
	return (
		<Panel
			title="Score and Cost by Case"
			label="Each case by how much the plugin changed its mean score and its mean cost of an attempt."
			x={x}
			y={y}
			xLabel="Change in Cost of an Attempt"
			yLabel="Change in Mean Score"
			zero
			marks={scales => (
				<>
					<Corners />
					{changes.map(({ score, cost }) => (
						<At
							left={scales.x(cost)}
							top={scales.y(score)}
							class="size-2.5 rounded-full bg-foreground ring-2 ring-card"
						/>
					))}
				</>
			)}
			points={changes.map(({ shift, score, cost }) => ({
				x: cost,
				y: score,
				label: `${shift.id}: ${formatChange(score)} score, ${formatDollarChange(cost)} an attempt.`,
				card: <ShiftCard shift={shift} />,
			}))}
		/>
	);
}

/** A case in its card: both means of each condition, and how the plugin changed them. */
function ShiftCard({ shift: { id, baseline, plugin } }: { shift: Shift }) {
	return (
		<span class="flex flex-col gap-1.5">
			<span class="font-mono font-medium">{id}</span>
			<span class="grid grid-cols-[auto_auto_auto] gap-x-3 gap-y-1">
				<CardRow
					term="Mean Score"
					value={`${formatRate(baseline.score)} → ${formatRate(plugin.score)}`}
					change={
						<span class={changeText(plugin.score - baseline.score)}>
							{formatChange(plugin.score - baseline.score)}
						</span>
					}
				/>
				<CardRow
					term="Cost of an Attempt"
					value={`${formatDollars(baseline.cost)} → ${formatDollars(plugin.cost)}`}
					change={
						<span class={changeText(baseline.cost - plugin.cost)}>
							{formatDollarChange(plugin.cost - baseline.cost)}
						</span>
					}
				/>
			</span>
		</span>
	);
}

function CardRow({ term, value, change }: { term: string; value: string; change: JSX.Element }) {
	return (
		<>
			<span class="text-muted-foreground">{term}</span>
			<span class="font-medium">{value}</span>
			<span class="font-medium">{change}</span>
		</>
	);
}

/**
 * What each quadrant of the plot of the cases means, in its corner of a two-by-two grid. Both axes
 * center no change, so the cells of the grid are the quadrants. The score decides the hue and the
 * cost its strength: green where the plugin scores higher, strongest when it also costs less, and
 * red where it scores lower, strongest when it also costs more.
 */
function Corners() {
	return (
		<span class="absolute inset-0 grid grid-cols-2 grid-rows-2 text-muted-foreground/70 *:p-1.5">
			<span class="bg-gain/15 text-gain">Better &amp; Cheaper</span>
			<span class="bg-gain/5 text-right">Better &amp; Pricier</span>
			<span class="flex items-end bg-loss/5">Worse &amp; Cheaper</span>
			<span class="flex items-end justify-end bg-loss/15 text-loss">Worse &amp; Pricier</span>
		</span>
	);
}

/** A case by the mean score and the mean cost of an attempt of each condition. */
export interface Shift {
	readonly id: string;
	readonly baseline: ConditionMeans;
	readonly plugin: ConditionMeans;
}

interface ConditionMeans {
	readonly score: number;
	/** In whole cents, so that the change of equal costs is exactly nothing. */
	readonly cost: number;
}
