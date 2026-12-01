import type { JSX } from '@solidjs/web';

import { axisOf } from '#html/client/ui/axis.ts';
import { changeText } from '#html/client/ui/charts.tsx';
import { formatChange, formatDollars, formatRate } from '#html/client/ui/format.ts';
import { At, Panel } from '#html/client/ui/plot.tsx';

import { formatDollarChange, meanCostOf } from './cost.ts';
import type { CaseRow } from './runs.ts';

/** Each case of a role whose arms both have a mean score and a mean cost of an attempt. */
export function shiftsOf(rows: readonly CaseRow[]) {
	return rows.flatMap(({ summary, runs, control }) => {
		if (typeof control === 'undefined') return [];
		const { mean: treatmentScore } = summary.plugin.summary;
		const { mean: controlScore } = control.arm.summary;
		const treatmentCost = meanCostOf(runs);
		const controlCost = meanCostOf(control.runs);
		return typeof treatmentScore === 'undefined' ||
			typeof controlScore === 'undefined' ||
			treatmentCost === null ||
			controlCost === null
			? []
			: [
					{
						id: summary.id,
						control: { score: controlScore, cost: controlCost },
						treatment: { score: treatmentScore, cost: treatmentCost },
					} satisfies Shift,
				];
	});
}

/**
 * One dot per case of a role: right costs more with the treatment, and up scores higher. The corners
 * name what each quadrant means.
 */
export function ShiftPlot({ shifts }: { shifts: readonly Shift[] }) {
	const changes = shifts.map(shift => ({
		shift,
		score: shift.treatment.score - shift.control.score,
		cost: shift.treatment.cost - shift.control.cost,
	}));
	// No change sits in the middle, and the axes reach at least two cents and ten points, so that
	// their ticks fall on whole cents.
	const cost = Math.max(0.02, reachOf(changes.map(({ cost: change }) => change)));
	const score = Math.max(0.1, reachOf(changes.map(({ score: change }) => change)));
	const x = axisOf({ min: -cost, max: cost, count: 4, format: formatDollarChange });
	const y = axisOf({ min: -score, max: score, count: 4, format: formatChange });
	return (
		<Panel
			title="Score and Cost by Case"
			label="Each case by how much the treatment changed its mean score and its mean cost of an attempt."
			x={x}
			y={y}
			xLabel="Change in Cost of an Attempt"
			yLabel="Change in Mean Score"
			zero
			marks={scales => (
				<>
					<Corners />
					{changes.map(({ score: change, cost: spent }) => (
						<At
							left={scales.x(spent)}
							top={scales.y(change)}
							class="size-2.5 rounded-full bg-foreground ring-2 ring-card"
						/>
					))}
				</>
			)}
			points={changes.map(({ shift, score: change, cost: spent }) => ({
				x: spent,
				y: change,
				label: `${shift.id}: ${formatChange(change)} score, ${formatDollarChange(spent)} an attempt.`,
				card: <ShiftCard shift={shift} />,
			}))}
		/>
	);
}

/** A case in its card: both means of each arm, and how the treatment changed them. */
function ShiftCard({ shift: { id, control, treatment } }: { shift: Shift }) {
	return (
		<span class="flex flex-col gap-1.5">
			<span class="font-mono font-medium">{id}</span>
			<span class="grid grid-cols-[auto_auto_auto] gap-x-3 gap-y-1">
				<CardRow
					term="Mean Score"
					value={`${formatRate(control.score)} → ${formatRate(treatment.score)}`}
					change={
						<span class={changeText(treatment.score - control.score)}>
							{formatChange(treatment.score - control.score)}
						</span>
					}
				/>
				<CardRow
					term="Cost of an Attempt"
					value={`${formatDollars(control.cost)} → ${formatDollars(treatment.cost)}`}
					change={
						<span class={changeText(control.cost - treatment.cost)}>
							{formatDollarChange(treatment.cost - control.cost)}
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

/** How far from no change the farthest value lies, so that the axis centers no change. */
function reachOf(values: readonly number[]) {
	return Math.max(...values.map(value => Math.abs(value)));
}

/**
 * What each quadrant of the plot of the cases means, in its corner of a two-by-two grid. Both axes
 * center no change, so the cells of the grid are the quadrants. The score decides the hue and the
 * cost its strength: green where the treatment scores higher, strongest when it also costs less, and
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

/** A case by the mean score and the mean cost of an attempt of each arm. */
export interface Shift {
	readonly id: string;
	readonly control: ArmMeans;
	readonly treatment: ArmMeans;
}

interface ArmMeans {
	readonly score: number;
	/** In whole cents, so that the change of equal costs is exactly nothing. */
	readonly cost: number;
}
