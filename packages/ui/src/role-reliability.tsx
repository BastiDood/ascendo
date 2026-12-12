import type { JSX } from '@solidjs/web';

import type { Axis } from './axis.ts';
import { CurvePlot, type ConditionCurve } from './curve-plot.tsx';

/** The rates of one condition of one role for each k from 1 up to the fewest attempts of any of its cases. */
export interface Reliability {
	readonly condition: ConditionCurve['condition'];
	readonly label: string;
	/** The chance that at least one of k attempts passes: pass@k. */
	readonly any: readonly number[];
	/** The chance that every one of k attempts passes: pass^k. */
	readonly every: readonly number[];
}

/** The pass@k and the pass^k of the conditions of one role in one panel each. The panels share the axis of k. */
export function RoleReliability({ curves, x }: { curves: readonly Reliability[]; x: Axis }) {
	return (
		<>
			<CurvePlot
				title={
					<>
						Any Pass
						<PassAtK />
					</>
				}
				label="Any pass, pass at k: the chance that at least one of k attempts passes."
				x={x}
				xLabel={<K />}
				curves={linesOf(curves, 'any')}
			/>
			<CurvePlot
				title={
					<>
						All Pass
						<PassHatK k={<mi>k</mi>} />
					</>
				}
				label="All pass, pass to the k: the chance that all k attempts pass."
				x={x}
				xLabel={<K />}
				curves={linesOf(curves, 'every')}
			/>
		</>
	);
}

function PassAtK() {
	return (
		<math class="text-muted-foreground">
			<mi>pass</mi>
			<mo>@</mo>
			<mi>k</mi>
		</math>
	);
}

function K() {
	return (
		<math>
			<mi>k</mi>
		</math>
	);
}

/** One rate of each condition as a line. */
function linesOf(curves: readonly Reliability[], rate: 'any' | 'every') {
	return curves.map(curve => ({
		condition: curve.condition,
		label: curve.label,
		rates: curve[rate],
	}));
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
