import { formatRate } from '@ascendo/format';
import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

import { axisOf, type Axis } from './axis.ts';
import { DOT } from './charts.tsx';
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

/** Where the last rate of a line sits: its k and the top of its label in pixels. */
interface LineEnd {
	readonly k: number;
	readonly top: number;
}

/**
 * Each line with its dots and its last rate beside its end. Two ends that would overlap move apart,
 * the baseline below the plugin.
 */
function CurveMarks({ scales, curves }: { scales: Scales; curves: readonly ConditionCurve[] }) {
	const plotted = curves.map(({ condition, rates }) => {
		const points = rates.map((rate, index) => ({ k: index + 1, rate }));
		return { condition, points, end: points.at(-1) };
	});
	const ends = plotted.reduce<LineEnd[]>((found, { end }) => {
		if (typeof end === 'object') found.push({ k: end.k, top: scales.y(end.rate) });
		return found;
	}, []);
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
				lines={plotted.map(({ condition, points }) => ({
					points: points.map(({ k, rate }) => [scales.x(k), scales.y(rate)] as const),
					class: condition === 'plugin' ? 'stroke-foreground' : 'stroke-muted-foreground',
				}))}
			/>
			{plotted.flatMap(({ condition, points }) =>
				points.map(({ k, rate }) => (
					<At left={scales.x(k)} top={scales.y(rate)} class={conditionDot(condition)} />
				)),
			)}
			{plotted.map(({ condition, end }) =>
				typeof end === 'undefined' ? null : (
					<span
						class={cn(
							'absolute ml-2.5 -translate-y-1/2 font-medium',
							crowded ? nudgeOf(condition) : '',
						)}
						style={{ left: `${scales.x(end.k)}%`, top: `${scales.y(end.rate)}%` }}
					>
						{formatRate(end.rate)}
					</span>
				),
			)}
		</>
	);
}

/** The dot of a condition as `DOT` draws it: hollow for the baseline, solid for the plugin. */
function conditionDot(condition: ConditionCurve['condition']) {
	switch (condition) {
		case 'baseline':
			return DOT.reference;
		case 'plugin':
			return cn(DOT.subject, 'ring-2 ring-card');
	}
}

/** Where the label of an end moves when it would overlap the other: the baseline goes below. */
function nudgeOf(condition: ConditionCurve['condition']) {
	switch (condition) {
		case 'baseline':
			return 'mt-2';
		case 'plugin':
			return '-mt-2';
	}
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
									class={condition === 'plugin' ? DOT.subject : DOT.reference}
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
