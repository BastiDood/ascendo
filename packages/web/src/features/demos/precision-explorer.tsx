import { formatRate } from '@ascendo/format';
import { axisOf } from '@ascendo/ui/axis.ts';
import { Lines, Panel, type Scales } from '@ascendo/ui/plot.tsx';
import { createSignal } from 'solid-js';

import { DEFAULT_SPREAD, halfWidthOf } from './budget-precision.ts';
import { RangeField } from './range-field.tsx';

const CASES_MIN = 2;
const CASES_MAX = 60;

const X = axisOf({ min: CASES_MIN, max: CASES_MAX, count: 6, format: String });
const Y = axisOf({
	min: 0,
	max: halfWidthOf(DEFAULT_SPREAD, CASES_MIN, 1),
	count: 4,
	format: formatRate,
});

/**
 * How the interval of a Verdict narrows with more Cases and more Runs. The chart draws the half width
 * against the number of Cases for one Run per Case and for the chosen Runs.
 */
export function PrecisionExplorer() {
	const [runs, setRuns] = createSignal(3);
	return (
		<div class="not-prose space-y-4 rounded-lg border bg-card p-4 text-sm">
			{() => {
				// The panel reads its props once. This expression reads the signal and renders it anew.
				const perCase = runs();
				return <PrecisionPanel runs={perCase} />;
			}}

			<div class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
				<span class="flex items-center gap-1.5">
					<span class="h-0.5 w-4 bg-muted-foreground" />1 Run per Case
				</span>
				<span class="flex items-center gap-1.5">
					<span class="h-0.5 w-4 bg-series-1" />
					{runs()} Runs per Case
				</span>
			</div>

			<RangeField
				label="Runs per Case"
				min={1}
				max={10}
				step={1}
				value={runs}
				format={String}
				setValue={setRuns}
			/>
			<p class="text-muted-foreground">
				Runs shrink only the noise of each case. Cases shrink both terms.
			</p>
		</div>
	);
}

/** The half width against the number of Cases, for one Run per Case and for `runs` Runs per Case. */
function PrecisionPanel({ runs }: { runs: number }) {
	return (
		<Panel
			label={`The half width of the interval falls from left to right. The colored curve has ${runs} runs per case.`}
			x={X}
			y={Y}
			xLabel="Cases"
			yLabel="Half Width"
			marks={scales => (
				<Lines
					lines={[
						{ points: curveOf(scales, 1), class: 'stroke-muted-foreground' },
						{ points: curveOf(scales, runs), class: 'stroke-series-1' },
					]}
				/>
			)}
		/>
	);
}

/** The half width against every number of Cases of the axis, as points in percentages of the plot area. */
function curveOf(scales: Scales, runs: number) {
	const points: [number, number][] = [];

	for (let cases = CASES_MIN; cases <= CASES_MAX; ++cases) {
		points.push([scales.x(cases), scales.y(halfWidthOf(DEFAULT_SPREAD, cases, runs))]);
	}

	return points;
}
