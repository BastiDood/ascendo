import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { positionOf, type Axis } from './axis.ts';

/** Where a value of each axis sits in the plot area as a percentage of its width or of its height from the top. */
export interface Scales {
	readonly x: (value: number) => number;
	readonly y: (value: number) => number;
}

const panelStyle = tv({
	base: '@container grid w-full grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs',
	variants: { endLabels: { true: 'pr-10', false: 'pr-3' } },
});

const gridLine = tv({
	variants: {
		axis: { x: 'w-px', y: 'h-px' },
		highlight: { true: 'bg-foreground/50', false: 'bg-border' },
	},
});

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
export interface PlotPoint extends PlotColumn {
	readonly y: number;
}

/**
 * A panel of one plot that fills the width it gets. A grid lays out the label of the y axis, its
 * ticks, the plot area, and the ticks and the label of the x axis, so that each takes the room of
 * its text. The ticks of an axis run evenly across it. Flex rows therefore space their labels and
 * their gridlines. The plot area stacks its layers in one cell. Only the marks sit at their values.
 * Each point gets a target over its mark. The target opens its card on hover
 * or focus without a script. Wide standalone charts get more height than plots in a row.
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
		<figure aria-label={label} class={panelStyle({ endLabels: endLabels === true })}>
			<Show when={typeof title !== 'undefined'}>
				<figcaption class="col-start-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
					<h3 class="flex items-baseline gap-2 text-sm font-medium">{title}</h3>
					{legend}
				</figcaption>
			</Show>
			<span class="col-start-1 flex rotate-180 items-center justify-center text-muted-foreground [writing-mode:vertical-rl]">
				{yLabel}
			</span>
			<span class="col-start-2 flex flex-col items-end justify-between text-muted-foreground">
				<For each={rows}>
					{tick => (
						<span class="flex h-0 items-center whitespace-nowrap">
							{y.format(tick)}
						</span>
					)}
				</For>
			</span>
			<div class="col-start-3 grid h-44 grid-cols-1 grid-rows-1 *:col-start-1 *:row-start-1 @md:h-48 @xl:h-56">
				<span class="flex flex-col justify-between">
					<For each={rows}>
						{tick => (
							<span
								class={gridLine({
									axis: 'y',
									highlight: zero === true && tick === 0,
								})}
							/>
						)}
					</For>
				</span>
				<span class="flex justify-between">
					<For each={x.ticks}>
						{tick => (
							<span
								class={gridLine({
									axis: 'x',
									highlight: zero === true && tick === 0,
								})}
							/>
						)}
					</For>
				</span>
				{marks(scales)}
				<Show when={columns} keyed>
					{columns => <ColumnBands columns={columns} position={scales.x} />}
				</Show>
				<For each={points}>
					{({ x, y, label, card }) => (
						<PointCard left={scales.x(x)} top={scales.y(y)} label={label} card={card} />
					)}
				</For>
			</div>
			<span class="col-start-3 flex justify-between text-muted-foreground">
				<For each={x.ticks}>
					{tick => (
						<span class="flex w-0 justify-center whitespace-nowrap last:translate-x-3 last:justify-end">
							<span class="min-w-6 shrink-0 text-center">{x.format(tick)}</span>
						</span>
					)}
				</For>
			</span>
			<span class="col-start-3 text-center text-muted-foreground">{xLabel}</span>
		</figure>
	);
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
			class="size-full overflow-visible"
		>
			<For each={lines}>
				{({ points, class: classes }) => (
					<polyline
						points={points.map(([left, top]) => `${left},${top}`).join(' ')}
						fill="none"
						stroke-width="2"
						stroke-linejoin="round"
						stroke-linecap="round"
						vector-effect="non-scaling-stroke"
						class={classes}
					/>
				)}
			</For>
		</svg>
	);
}

export interface PlotLine {
	/** Each point as its percentages of the width and of the height from the top. */
	readonly points: readonly (readonly [number, number])[];
	readonly class: string;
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

	return (
		<For each={columns}>
			{({ x, label, card }) => {
				const left = position(x);
				const at = `${left}%`;
				const start = Math.max(0, left - step / 2);
				const end = Math.min(100, left + step / 2);
				return (
					<svg class={TARGET_LAYER}>
						<rect
							tabindex="0"
							aria-label={label}
							x={`${start}%`}
							width={`${end - start}%`}
							height="100%"
							class="peer pointer-events-auto fill-transparent outline-none"
						/>
						<line
							x1={at}
							x2={at}
							y2="100%"
							class="invisible stroke-foreground/40 peer-hover:visible peer-focus-visible:visible"
						/>
						<foreignObject x={at} width="100%" height="100%" class={CARD_LAYER}>
							<span class={cardStyle({ side: left < 50 ? 'right' : 'left' })}>
								{card}
							</span>
						</foreignObject>
					</svg>
				);
			}}
		</For>
	);
}

const TARGET_LAYER = 'pointer-events-none size-full overflow-visible hover:z-10 focus-within:z-10';
const CARD_LAYER = 'invisible overflow-visible peer-hover:visible peer-focus-visible:visible';
const cardStyle = tv({
	base: 'block w-max max-w-full rounded-md border bg-popover px-2.5 py-2 text-left text-xs wrap-anywhere shadow-md',
	variants: {
		side: {
			left: '-translate-x-full -ml-2',
			right: 'translate-x-2',
			above: '-translate-x-[var(--point,50%)] -mt-3 -translate-y-full',
			below: '-translate-x-[var(--point,50%)] translate-y-3',
		},
	},
});

interface PointCardProps extends Pick<PlotPoint, 'label' | 'card'> {
	readonly left: number;
	readonly top: number;
}

/** Match the fraction across the card to the point on the plot. Without typed attr() the card centers. */
function PointCard({ left, top, label, card }: PointCardProps) {
	const x = `${left}%`;
	const y = `${top}%`;
	return (
		<svg class={TARGET_LAYER}>
			<circle cx={x} cy={y} r="6" class="fill-foreground stroke-card stroke-2" />
			<circle
				tabindex="0"
				aria-label={label}
				cx={x}
				cy={y}
				r="8"
				class="peer pointer-events-auto fill-transparent stroke-2 outline-none hover:stroke-foreground/60 focus-visible:stroke-ring"
			/>
			<foreignObject
				x={x}
				y={y}
				width="100%"
				height="100%"
				class={cn(
					CARD_LAYER,
					'[--point:attr(x_type(<percentage>))] not-supports-[x:attr(x_type(<percentage>))]:[x:50%]',
				)}
			>
				<span class={cardStyle({ side: top < 50 ? 'below' : 'above' })}>{card}</span>
			</foreignObject>
		</svg>
	);
}
