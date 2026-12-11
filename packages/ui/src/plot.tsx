import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

import { positionOf, type Axis } from './axis.ts';

/** Where a value of each axis sits in the plot area as a percentage of its width or of its height from the top. */
export interface Scales {
	readonly x: (value: number) => number;
	readonly y: (value: number) => number;
}

interface PanelProps {
	/** Absent where a grid of panels titles its columns instead. */
	readonly title?: JSX.Element;
	/** What the panel plots as a sentence for assistive technology. */
	readonly label: string;
	/** Its ticks run evenly from one end of its domain to the other. */
	readonly x: Axis;
	/** Its ticks run evenly from one end of its domain to the other. */
	readonly y: Axis;
	readonly xLabel: JSX.Element;
	/** What the y axis measures, when the title does not say it. */
	readonly yLabel?: string;
	/** Whether the plot keeps room on its right for the labels at the ends of its lines. */
	readonly endLabels?: true;
	/** A tick of either axis that marks no change gets a stronger line. */
	readonly zero?: true;
	/** What explains the marks, beside the title. */
	readonly legend?: JSX.Element;
	/** The marks, which sit at their values on the scales. */
	readonly marks: (scales: Scales) => JSX.Element;
	/** The marks of a scatter plot, each of which a hover or a focus explains in a card of its own. */
	readonly points?: readonly PlotPoint[];
	/**
	 * The values of x of a line chart, each of which a hover or a focus anywhere above it explains in
	 * one card for every line.
	 */
	readonly columns?: readonly PlotColumn[];
}

/** A value of x of a line chart together with the card of every line at it. */
export interface PlotColumn {
	readonly x: number;
	/** What the card says as a sentence for assistive technology. */
	readonly label: string;
	readonly card: JSX.Element;
}

/** A mark that opens a card on hover or focus. */
export interface PlotPoint {
	readonly x: number;
	readonly y: number;
	/** What the card says as a sentence for assistive technology. */
	readonly label: string;
	readonly card: JSX.Element;
}

/**
 * A panel of one plot that fills the width it gets. A grid lays out the label of the y axis, its
 * ticks, the plot area, and the ticks and the label of the x axis, so that each takes the room of
 * its text. The ticks of an axis run evenly across it. Flex rows therefore space their labels and
 * their gridlines. The plot area keeps its aspect ratio and stacks its layers in one cell. Only the
 * marks sit at their values. Each point gets a target over its mark, which opens its card on hover
 * or focus without a script. A wider panel draws a flatter plot area. It thus never grows taller than
 * its reader needs.
 */
export function Panel({
	title,
	label,
	x,
	y,
	xLabel,
	yLabel,
	endLabels,
	zero,
	legend,
	marks,
	points,
	columns,
}: PanelProps) {
	// The y axis grows upward. A position counts from the top.
	const scales = {
		x: (value: number) => positionOf(x, value),
		y: (value: number) => 100 - positionOf(y, value),
	} satisfies Scales;
	const rows = [...y.ticks].toReversed();
	return (
		<figure
			aria-label={label}
			class={cn(
				'@container grid w-full grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2 gap-y-1.5 text-xs',
				endLabels === true ? 'pr-10' : 'pr-3',
			)}
		>
			{typeof title === 'undefined' ? null : (
				<figcaption class="col-start-3 mb-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
					<h3 class="flex items-baseline gap-2 text-sm font-medium">{title}</h3>
					{legend}
				</figcaption>
			)}
			<span class="col-start-1 flex rotate-180 items-center justify-center text-muted-foreground [writing-mode:vertical-rl]">
				{yLabel}
			</span>
			<span class="col-start-2 flex flex-col items-end justify-between text-muted-foreground">
				{rows.map(tick => (
					<span class="flex h-0 items-center whitespace-nowrap">{y.format(tick)}</span>
				))}
			</span>
			<div class="col-start-3 grid aspect-[3/2] *:col-start-1 *:row-start-1 @sm:aspect-[2/1] @2xl:aspect-[5/2]">
				<span class="flex flex-col justify-between">
					{rows.map(tick => (
						<span class={cn('h-px', lineOf(zero, tick))} />
					))}
				</span>
				<span class="flex justify-between">
					{x.ticks.map(tick => (
						<span class={cn('w-px', lineOf(zero, tick))} />
					))}
				</span>
				<span class="relative">
					{typeof columns === 'undefined' ? null : (
						<ColumnBands columns={columns} position={scales.x} />
					)}
					{marks(scales)}
					{points?.map(({ x, y, label, card }) => {
						const at = { left: scales.x(x), top: scales.y(y) };
						return (
							<PointCard
								at={at}
								toward={{ right: at.left < 50, down: at.top < 50 }}
								label={label}
								card={card}
							/>
						);
					})}
				</span>
			</div>
			<span class="col-start-3 flex justify-between text-muted-foreground">
				{x.ticks.map(tick => (
					<span class="flex w-0 justify-center whitespace-nowrap">{x.format(tick)}</span>
				))}
			</span>
			<span class="col-start-3 text-center text-muted-foreground">{xLabel}</span>
		</figure>
	);
}

/** A tick that marks no change on a plot that has it gets a stronger line than the others. */
function lineOf(zero: true | undefined, tick: number) {
	return zero === true && tick === 0 ? 'bg-foreground/50' : 'bg-border';
}

/**
 * The lines of a plot through points in percentages of the plot area. The drawing stretches with the
 * area. Its strokes keep their width.
 */
export function Lines({ lines }: { lines: readonly PlotLine[] }) {
	return (
		<svg
			viewBox="0 0 100 100"
			preserveAspectRatio="none"
			aria-hidden="true"
			class="absolute inset-0 size-full overflow-visible"
		>
			{lines.map(({ points, class: classes }) => (
				<polyline
					points={points.map(([left, top]) => `${left},${top}`).join(' ')}
					fill="none"
					stroke-width="2"
					stroke-linejoin="round"
					stroke-linecap="round"
					vector-effect="non-scaling-stroke"
					class={classes}
				/>
			))}
		</svg>
	);
}

export interface PlotLine {
	/** Each point as its percentages of the width and of the height from the top. */
	readonly points: readonly (readonly [number, number])[];
	readonly class: string;
}

/** A mark or a label centered on its point. Its position is in percentages of the plot area. */
export function At({
	left,
	top,
	class: classes,
	children,
}: {
	left: number;
	top: number;
	class: string;
	children?: JSX.Element;
}) {
	return (
		<span
			class={cn('absolute -translate-1/2', classes)}
			style={{ left: `${left}%`, top: `${top}%` }}
		>
			{children}
		</span>
	);
}

/**
 * A band around each value of x that is as wide as the step between two values. The band shows a
 * guide through the value and its card while a pointer is over it or it has the focus. The card
 * opens toward the middle of the plot.
 */
function ColumnBands({
	columns,
	position,
}: {
	columns: readonly PlotColumn[];
	position: (value: number) => number;
}) {
	// The values of x of a line chart step evenly. The first two therefore give the width of every band.
	const [first, second] = columns;
	const step =
		typeof first === 'undefined' || typeof second === 'undefined'
			? 100
			: position(second.x) - position(first.x);
	return columns.map(({ x, label, card }) => {
		const left = position(x);
		return (
			<button
				type="button"
				aria-label={label}
				class="group/column absolute inset-y-0 z-10 -translate-x-1/2 cursor-default outline-none"
				style={{ left: `${left}%`, width: `${step}%` }}
			>
				<span class="invisible absolute inset-y-0 left-1/2 w-px bg-foreground/40 group-hover/column:visible group-focus-visible/column:visible" />
				<span
					class={cn(
						'invisible absolute top-0 z-20 w-max rounded-md border bg-popover px-2.5 py-2 text-left text-xs shadow-md group-hover/column:visible group-focus-visible/column:visible',
						left < 50 ? 'left-1/2 ml-2' : 'right-1/2 mr-2',
					)}
				>
					{card}
				</span>
			</button>
		);
	});
}

interface PointCardProps {
	/** Where the mark sits in percentages of the plot area. */
	readonly at: { readonly left: number; readonly top: number };
	/** Which way the card opens: toward the middle of the plot, so that the section does not clip it. */
	readonly toward: { readonly right: boolean; readonly down: boolean };
	readonly label: string;
	readonly card: JSX.Element;
}

/** The target of a mark, which opens its card on hover or focus. */
function PointCard({ at: { left, top }, toward, label, card }: PointCardProps) {
	const across = toward.right ? 'left-0' : 'right-0';
	const down = toward.down ? 'top-full mt-1' : 'bottom-full mb-1';
	return (
		<button
			type="button"
			aria-label={label}
			class="group/point absolute size-4 -translate-1/2 cursor-default rounded-full outline-none hover:z-10 hover:ring-2 hover:ring-foreground/60 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring"
			style={{ left: `${left}%`, top: `${top}%` }}
		>
			<span
				class={cn(
					'invisible absolute z-20 w-max rounded-md border bg-popover px-2.5 py-2 text-left text-xs shadow-md group-hover/point:visible group-focus-visible/point:visible',
					across,
					down,
				)}
			>
				{card}
			</span>
		</button>
	);
}
