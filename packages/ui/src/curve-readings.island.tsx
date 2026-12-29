import { formatRate } from '@ascendo/format';
import { createRoot, For, Show } from 'solid-js';
import { cx } from 'tailwind-variants/lite';

import { useCurvePointer } from '#curve-pointer';

import { positionOf, type Axis } from './axis.ts';
import { island } from './island.tsx';
import { cardStyle } from './plot.tsx';
import {
	formatMixedRate,
	type ReliabilityPanel,
	type ReliabilityPoint,
} from './reliability-rates.ts';

interface ReadingsProps {
	readonly panels: readonly ReliabilityPanel[];
	readonly domain: Axis['domain'];
}

export const CurveReadings = island('readings', Readings, 'div');

function Readings({ panels, domain }: ReadingsProps) {
	const columns = Array.from(
		{ length: Math.max(...panels.map(({ points }) => points.length)) },
		(_, index) => index,
	);

	return (
		<For each={columns}>
			{index => (
				<div class="group/column contents">
					<For each={panels}>
						{({ condition, label, points }) => (
							<Show when={points[index]} keyed>
								{point => (
									<CurveReading
										condition={condition}
										label={label}
										point={point}
										domain={domain}
									/>
								)}
							</Show>
						)}
					</For>
				</div>
			)}
		</For>
	);
}

interface ReadingProps extends Pick<ReliabilityPanel, 'condition' | 'label'> {
	readonly domain: Axis['domain'];
	readonly point: ReliabilityPoint;
}

/** Position each reading over its own plot even when the panels wrap to different rows. */
function CurveReading({ condition, label, domain, point: { k, any, every } }: ReadingProps) {
	// Keep the browser-only signals out of the hydration key sequence of the markup.
	const { setBoundary, setCard, setReference, interactions, transform } =
		createRoot(useCurvePointer);
	const x = { domain };
	const left = positionOf(x, k);
	const start = Math.max(0, positionOf(x, k - 0.5));
	const end = Math.min(100, positionOf(x, k + 0.5));
	const anyPass = formatRate(any);
	const allPass = formatRate(every);
	const mixed = formatMixedRate(any, every);
	const single = k === 1;
	const description = `${label}, k = ${k}. Any Pass ${anyPass}. All Pass ${allPass}. Mixed ${mixed}.${single ? ' One Run per Case.' : ''}`;
	return (
		<div
			ref={setBoundary}
			class={cx(
				'@container pointer-events-none absolute top-[anchor(top)] left-[anchor(left)] h-[anchor-size(height)] w-[anchor-size(width)]',
				condition === 'baseline'
					? '[position-anchor:--baseline]'
					: '[position-anchor:--plugin]',
			)}
		>
			<svg class="absolute inset-0 size-full">
				<rect
					{...interactions?.getReferenceProps()}
					ref={setReference}
					tabindex="0"
					aria-label={description}
					class="pointer-events-auto fill-transparent outline-none"
					x={`${start}%`}
					width={`${end - start}%`}
					height="100%"
				/>
			</svg>
			<span
				aria-hidden="true"
				class="invisible absolute inset-0 group-has-focus-visible/column:visible group-not-has-focus-visible/plots:group-hover/column:visible"
			>
				<span
					class="absolute inset-y-0 w-px bg-foreground/40"
					style={{ left: `${left}%` }}
				/>
				<span
					ref={setCard}
					class={cx(
						cardStyle(),
						'absolute top-0 left-0 [transform:var(--pointer-position,var(--column-position))] group-has-focus-visible/plots:[transform:var(--column-position)]',
					)}
					style={{
						'--pointer-position': transform?.(),
						'--column-position': `translateX(calc(${left}cqw - ${left}%))`,
					}}
				>
					<span class="flex flex-col gap-1">
						<span class="text-muted-foreground">
							<math>
								<mi>k</mi>
								<mo>=</mo>
								<mn>{k}</mn>
							</math>
							<Show when={single}> (One Run per Case)</Show>
						</span>
						<span class="grid grid-cols-[auto_auto] gap-x-3">
							<span>Any Pass</span>
							<span class="text-right font-medium">{anyPass}</span>
							<span>All Pass</span>
							<span class="text-right font-medium">{allPass}</span>
							<span>Mixed</span>
							<span class="text-right font-medium">{mixed}</span>
						</span>
					</span>
				</span>
			</span>
		</div>
	);
}
