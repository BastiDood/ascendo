import { formatRate } from '@ascendo/format';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { tv } from 'tailwind-variants';

import { axisOf, type Axis } from './axis.ts';
import { DOT_REFERENCE, DOT_SUBJECT } from './charts.tsx';
import { Lines, Panel, type PlotColumn, type Scales } from './plot.tsx';

/** The rates of one condition for each k from 1 up. */
export interface ConditionCurve {
	readonly condition: 'baseline' | 'plugin';
	/** The name of the condition that the card of each k shows. */
	readonly label: string;
	readonly rates: readonly number[];
}

interface CurvePlotProps {
	readonly title: JSX.Element;
	/** What the panel plots as a sentence for assistive technology. */
	readonly label: string;
	/** The axis of k. */
	readonly x: Axis;
	readonly xLabel: JSX.Element;
	/** What explains the lines, beside the title. */
	readonly legend?: JSX.Element;
	readonly curves: readonly ConditionCurve[];
}

const RATE = axisOf({ min: 0, max: 1, count: 4, format: formatRate });

const curve = tv({
	slots: { line: '', points: '', dot: '' },
	variants: {
		condition: {
			baseline: {
				line: 'stroke-muted-foreground',
				points: 'fill-card stroke-muted-foreground',
				dot: DOT_REFERENCE,
			},
			plugin: {
				line: 'stroke-foreground',
				points: 'fill-foreground stroke-card',
				dot: DOT_SUBJECT,
			},
		},
	},
})();

/**
 * A rate of each condition by k in one panel. Each line has its dots and its last rate beside its end.
 * A hover or a focus on a k opens a card with the rate of every line at it.
 */
export function CurvePlot({ title, label, x, xLabel, legend, curves }: CurvePlotProps) {
	return (
		<Panel
			title={title}
			label={label}
			x={x}
			y={RATE}
			xLabel={xLabel}
			endLabels
			legend={legend}
			marks={scales => <CurveMarks scales={scales} curves={curves} />}
			columns={columnsOf(curves)}
		/>
	);
}

interface Endpoint {
	readonly plugin: boolean;
	readonly x: number;
	readonly y: number;
	readonly rate: number;
}

/**
 * Each line has its last rate beside its end. Labels that would overlap share the space equally.
 * A tie puts the plugin above the baseline.
 */
function CurveMarks({ scales, curves }: { scales: Scales; curves: readonly ConditionCurve[] }) {
	const ends: Endpoint[] = [];
	const lines = curves.map(({ condition, rates }) => {
		const plugin = condition === 'plugin';
		const points = rates.map((rate, index) => [scales.x(index + 1), scales.y(rate)] as const);
		const end = points.at(-1);
		const rate = rates.at(-1);
		if (typeof end !== 'undefined' && typeof rate === 'number') {
			const [x, y] = end;
			ends.push({ plugin, x, y, rate });
		}

		return { points, condition, class: curve.line({ condition }) };
	});

	const endpoints = ends.values();
	const { value: first } = endpoints.next();
	const { value: second } = endpoints.next();
	let middle: number | undefined;
	if (typeof first !== 'undefined' && typeof second !== 'undefined' && first.x === second.x) {
		middle = (first.y + second.y) / 2;
	}
	return (
		<>
			<Lines lines={lines} />
			<svg class="size-full overflow-visible">
				<For each={lines}>
					{({ points, condition }) => (
						<g class={curve.points({ condition })} stroke-width="2">
							<For each={points}>
								{([x, y]) => (
									<circle
										cx={`${x}%`}
										cy={`${y}%`}
										r={condition === 'plugin' ? 6 : 4}
									/>
								)}
							</For>
						</g>
					)}
				</For>
				<For each={ends}>
					{({ plugin, x, y, rate }) => {
						let position = `${y}%`;
						if (typeof middle === 'number') {
							const above = y < middle || (y === middle && plugin);
							position = above
								? `min(${y}%, ${middle}% - 0.5lh)`
								: `max(${y}%, ${middle}% + 0.5lh)`;
						}
						return (
							<foreignObject
								x={`${x}%`}
								y={position}
								width="1"
								height="1"
								class="overflow-visible"
							>
								<span class="ml-2.5 block w-max -translate-y-1/2 font-medium">
									{formatRate(rate)}
								</span>
							</foreignObject>
						);
					}}
				</For>
			</svg>
		</>
	);
}

/** The rate of one condition at one k. */
interface ConditionRate {
	readonly condition: ConditionCurve['condition'];
	readonly label: string;
	readonly rate: number;
}

/** Each value of k that a line reaches together with the card of the rate of every line at it. */
function columnsOf(curves: readonly ConditionCurve[]) {
	const depth = Math.max(0, ...curves.map(({ rates }) => rates.length));
	return Array.from({ length: depth }, (_, index) => {
		const k = index + 1;
		const rates = curves.reduce<ConditionRate[]>((reached, { condition, label, rates }) => {
			const rate = rates[index];
			if (typeof rate === 'number') reached.push({ condition, label, rate });
			return reached;
		}, []);
		return {
			x: k,
			label: `k = ${k}: ${rates.map(({ label, rate }) => `${label} ${formatRate(rate)}`).join(', ')}.`,
			card: (
				<span class="flex flex-col gap-1.5">
					<math class="text-muted-foreground">
						<mi>k</mi>
						<mo>=</mo>
						<mn>{k}</mn>
					</math>
					<span class="grid grid-cols-[auto_auto_auto] items-center gap-x-2 gap-y-1">
						<For each={rates}>
							{({ condition, label, rate }) => (
								<>
									<span class={curve.dot({ condition })} />
									<span>{label}</span>
									<span class="text-right font-medium">{formatRate(rate)}</span>
								</>
							)}
						</For>
					</span>
				</span>
			),
		} satisfies PlotColumn;
	});
}
