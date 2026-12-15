import { formatRate } from '@ascendo/format';
import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

import { axisOf, type Axis } from './axis.ts';
import { DOT_REFERENCE, DOT_SUBJECT } from './charts.tsx';
import { At, Lines, Panel, type PlotColumn, type Scales } from './plot.tsx';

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

/**
 * Each line has its last rate beside its end. Labels that would overlap share the space equally.
 * A tie puts the plugin above the baseline.
 */
function CurveMarks({ scales, curves }: { scales: Scales; curves: readonly ConditionCurve[] }) {
	const plotted = curves.map(({ condition, rates }) => {
		const points = rates.map((rate, index) => ({ k: index + 1, rate }));
		return { condition, points };
	});
	const ends = plotted.flatMap(({ condition, points }) => {
		const end = points.at(-1);
		return typeof end === 'undefined' ? [] : [{ ...end, condition, top: scales.y(end.rate) }];
	});
	const [first, second] = ends;
	// Reserve half a line on each side of the midpoint at any plot height.
	let middle: number | undefined;
	if (typeof first !== 'undefined' && typeof second !== 'undefined' && first.k === second.k) {
		middle = (first.top + second.top) / 2;
	}
	return (
		<>
			<Lines
				lines={plotted.map(({ condition, points }) => ({
					points: points.map(({ k, rate }) => [scales.x(k), scales.y(rate)] as const),
					class: cn('stroke-muted-foreground', {
						'stroke-foreground': condition === 'plugin',
					}),
				}))}
			/>
			{plotted.flatMap(({ condition, points }) =>
				points.map(({ k, rate }) => (
					<At
						left={scales.x(k)}
						top={scales.y(rate)}
						class={cn({
							[DOT_REFERENCE]: condition === 'baseline',
							[DOT_SUBJECT]: condition === 'plugin',
							'ring-2 ring-card': condition === 'plugin',
						})}
					/>
				)),
			)}
			{ends.map(({ condition, k, rate, top }) => {
				let position = `${top}%`;
				if (typeof middle === 'number') {
					const above = top < middle || (top === middle && condition === 'plugin');
					position = above
						? `min(${top}%, ${middle}% - 0.5lh)`
						: `max(${top}%, ${middle}% + 0.5lh)`;
				}
				return (
					<span
						class="absolute ml-2.5 -translate-y-1/2 font-medium"
						style={{ left: `${scales.x(k)}%`, top: position }}
					>
						{formatRate(rate)}
					</span>
				);
			})}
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
						{rates.map(({ condition, label, rate }) => (
							<>
								<span
									class={cn({
										[DOT_SUBJECT]: condition === 'plugin',
										[DOT_REFERENCE]: condition === 'baseline',
									})}
								/>
								<span>{label}</span>
								<span class="text-right font-medium">{formatRate(rate)}</span>
							</>
						))}
					</span>
				</span>
			),
		} satisfies PlotColumn;
	});
}
