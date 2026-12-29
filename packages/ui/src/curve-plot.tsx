import { formatRate } from '@ascendo/format';
import { For } from 'solid-js';
import { tv } from 'tailwind-variants';

import { axisOf, type Axis } from './axis.ts';
import { DOT_REFERENCE, DOT_SUBJECT } from './charts.tsx';
import { Panel, type Scales } from './plot.tsx';
import type { ReliabilityPanel } from './reliability-rates.ts';

const RATE = axisOf({ min: 0, max: 1, count: 4, format: formatRate });

const marker = tv({
	base: 'stroke-[1.5]',
	variants: {
		condition: {
			baseline: 'fill-card',
			plugin: '',
		},
		metric: {
			any: 'stroke-series-1',
			every: 'stroke-score-pass',
		},
	},
	compoundVariants: [
		{ condition: 'plugin', metric: 'any', class: 'fill-series-1' },
		{ condition: 'plugin', metric: 'every', class: 'fill-score-pass' },
	],
});

interface CurvePlotProps extends ReliabilityPanel {
	readonly x: Axis;
}

/** Both rates for one Condition. The area between them is the chance of a mix of passes and failures. */
export function CurvePlot({ condition, label, x, points }: CurvePlotProps) {
	const { dot, plot } =
		condition === 'baseline'
			? { dot: DOT_REFERENCE, plot: '[anchor-name:--baseline]' }
			: { dot: DOT_SUBJECT, plot: '[anchor-name:--plugin]' };
	return (
		<Panel
			title={
				<>
					<span aria-hidden="true" class={dot} />
					{label}
				</>
			}
			label={`${label} Reliability: Any Pass, All Pass, and Mixed by number of Runs.`}
			x={x}
			y={RATE}
			xLabel={
				<>
					Runs per Case (
					<math>
						<mi>k</mi>
					</math>
					)
				</>
			}
			marks={scales => <CurveMarks scales={scales} condition={condition} points={points} />}
			plotClass={plot}
		/>
	);
}

interface CurveMarksProps extends Pick<CurvePlotProps, 'condition' | 'points'> {
	readonly scales: Scales;
}

function CurveMarks({ scales, condition, points }: CurveMarksProps) {
	const marks = points.map(({ k, any, every }) => ({
		x: scales.x(k),
		any: scales.y(any),
		every: scales.y(every),
	}));
	const any = marks.map(({ x, any }) => `${x},${any}`);
	const every = marks.map(({ x, every }) => `${x},${every}`);

	return (
		<>
			<svg
				viewBox="0 0 100 100"
				preserveAspectRatio="none"
				aria-hidden="true"
				stroke-width="2"
				stroke-linejoin="round"
				stroke-linecap="round"
				class="size-full overflow-visible"
			>
				<polygon
					points={[...any, ...every.toReversed()].join(' ')}
					class="fill-series-4/35"
				/>
				<polyline
					points={any.join(' ')}
					fill="none"
					vector-effect="non-scaling-stroke"
					class="stroke-series-1"
				/>
				<polyline
					points={every.join(' ')}
					fill="none"
					vector-effect="non-scaling-stroke"
					class="stroke-score-pass"
				/>
			</svg>
			<svg aria-hidden="true" class="size-full overflow-visible">
				<For each={marks}>
					{({ x, any, every }) => {
						const [outer, inner] = any === every ? [5, 2.5] : [3.5, 3.5];
						return (
							<>
								<circle
									cx={`${x}%`}
									cy={`${any}%`}
									r={outer}
									class={marker({ condition, metric: 'any' })}
								/>
								<circle
									cx={`${x}%`}
									cy={`${every}%`}
									r={inner}
									class={marker({ condition, metric: 'every' })}
								/>
							</>
						);
					}}
				</For>
			</svg>
		</>
	);
}
