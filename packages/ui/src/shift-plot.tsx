import { formatChange, formatDollarChange, formatDollars, formatRate } from '@ascendo/format';
import type { JSX } from '@solidjs/web';

import { axisOf } from './axis.ts';
import { changeText } from './charts.tsx';
import { At, Panel } from './plot.tsx';

/** How far each axis reaches past the largest change on it. */
const HEADROOM = 1.15;

/**
 * One dot per case of a role: right costs more with the plugin; up scores higher. The corners
 * name what each quadrant means.
 */
export function ShiftPlot({ shifts }: { shifts: readonly CaseShift[] }) {
	const changes = shifts.map(shift => ({
		shift,
		score: shift.plugin.score - shift.baseline.score,
		cost: shift.plugin.cost - shift.baseline.cost,
	}));
	// No change sits in the middle. The axes reach at least two cents and ten points, so that
	// their ticks fall on whole cents. The headroom keeps the largest change off the frame.
	const cost = Math.max(0.02, ...changes.map(({ cost }) => Math.abs(cost) * HEADROOM));
	const score = Math.max(0.1, ...changes.map(({ score }) => Math.abs(score) * HEADROOM));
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

/** A case in its card: both means of each condition and how the plugin changed them. */
function ShiftCard({ shift: { id, baseline, plugin } }: { shift: CaseShift }) {
	return (
		<span class="flex flex-col gap-1.5">
			<span class="font-mono font-medium">{id}</span>
			<span class="grid grid-cols-[repeat(4,max-content)] @sm:grid-cols-[repeat(5,max-content)] gap-x-1 gap-y-1">
				<CardRow
					term="Mean Score"
					from={formatRate(baseline.score)}
					to={formatRate(plugin.score)}
					change={
						<span class={changeText(plugin.score - baseline.score)}>
							{formatChange(plugin.score - baseline.score)}
						</span>
					}
				/>
				<CardRow
					term="Cost of an Attempt"
					from={formatDollars(baseline.cost)}
					to={formatDollars(plugin.cost)}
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

function CardRow({
	term,
	from,
	to,
	change,
}: {
	term: string;
	from: string;
	to: string;
	change: JSX.Element;
}) {
	return (
		<>
			<span class="col-span-full pr-2 text-muted-foreground @sm:col-span-1">{term}</span>
			<span class="text-right font-medium">{from}</span>
			<span class="text-muted-foreground">{'\u2192'}</span>
			<span class="text-left font-medium">{to}</span>
			<span class="pl-2 font-medium">{change}</span>
		</>
	);
}

/**
 * What each quadrant of the plot of the cases means in its corner of a two-by-two grid. Both axes
 * center no change. The cells of the grid are therefore the quadrants. The score decides the hue and
 * the cost its strength: green where the plugin scores higher, strongest when it also costs less;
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
export interface CaseShift {
	readonly id: string;
	readonly baseline: ConditionMeans;
	readonly plugin: ConditionMeans;
}

interface ConditionMeans {
	readonly score: number;
	/** In whole cents, so that the change of equal costs is exactly nothing. */
	readonly cost: number;
}
