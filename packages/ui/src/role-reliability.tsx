import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';

import type { Axis } from './axis.ts';
import { CurvePlot } from './curve-plot.tsx';
import { CurveReadings } from './curve-readings.island.tsx';
import type { ReliabilityPanel, ReliabilityPoint } from './reliability-rates.ts';

/** The rates of one Condition of one Role for each k from 1 up to the fewest Counted Runs of any Case. */
export interface Reliability extends Pick<ReliabilityPanel, 'condition' | 'label'> {
	/** The chance that at least one of k Runs passes: pass@k. */
	readonly any: readonly number[];
	/** The chance that every one of k Runs passes: pass^k. */
	readonly every: readonly number[];
}

interface RoleReliabilityProps {
	readonly curves: readonly Reliability[];
	readonly x: Axis;
	readonly children?: JSX.Element;
}

/** Each Condition gets a panel on the same scale. Hover and keyboard focus select the same k in each panel. */
export function RoleReliability(props: RoleReliabilityProps) {
	const panels = props.curves.map(({ condition, label, any, every }) => {
		const points: ReliabilityPoint[] = [];
		for (const [index, rate] of any.entries()) {
			const all = every[index];
			if (typeof all === 'undefined') break;
			points.push({ k: index + 1, any: rate, every: all });
		}
		return { condition, label, points };
	});

	return (
		<div class="flex w-full flex-col items-center gap-2">
			<span class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
				<span class="inline-flex items-center gap-1.5" title="At least one Run passes.">
					<span aria-hidden="true" class="h-0.5 w-4 rounded-full bg-series-1" />
					Any Pass
					<math class="text-muted-foreground">
						<mi>pass</mi>
						<mo>@</mo>
						<mi>k</mi>
					</math>
				</span>
				<span class="inline-flex items-center gap-1.5" title="Every Run passes.">
					<span aria-hidden="true" class="h-0.5 w-4 rounded-full bg-score-pass" />
					All Pass
					<PassHatK k={<mi>k</mi>} />
				</span>
				<span
					class="inline-flex items-center gap-1.5"
					title="Some Runs pass and some fail."
				>
					<span aria-hidden="true" class="h-2.5 w-4 rounded-sm bg-series-4/35" />
					Mixed
				</span>
			</span>
			<div class="reliability-plots group/plots relative flex w-full flex-wrap justify-center gap-x-6 gap-y-3 text-xs [anchor-scope:--baseline,--plugin] *:max-w-[64ch] *:flex-[1_1_40ch]">
				<For each={panels}>{panel => <CurvePlot {...panel} x={props.x} />}</For>
				<CurveReadings panels={panels} domain={props.x.domain} />
				{props.children}
			</div>
		</div>
	);
}

/** The pass^k. It shows k as a letter or as a number. */
export function PassHatK({ k }: { k: JSX.Element }) {
	return (
		<math class="text-muted-foreground">
			<msup>
				<mi>pass</mi>
				{k}
			</msup>
		</math>
	);
}
