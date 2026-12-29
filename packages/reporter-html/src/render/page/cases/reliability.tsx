import { RATE_GRID } from '@ascendo/ui/charts.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { PassHatK, type Reliability } from '@ascendo/ui/role-reliability.tsx';
import { cn } from 'tailwind-variants';

import { Metric } from './graders.tsx';
import { scoreSample } from './metrics.ts';
import type { RoleCurves } from './role-curves.ts';

export { hiddenConditions } from './role-curves.ts';

/** A folded Role shows All Pass at the greatest k that every displayed Condition reaches. */
export function AllPassPreview({ curves, depth }: Pick<RoleCurves, 'curves' | 'depth'>) {
	const rates: Partial<Record<Reliability['condition'], number>> = {};
	for (const { condition, every } of curves) {
		const rate = every[depth - 1];
		if (typeof rate === 'number') rates[condition] = rate;
	}
	return (
		<Pill
			kind={<PassHatK k={<mn>{depth}</mn>} />}
			tone="neutral"
			title={`The chance that all ${depth} Runs pass.`}
		>
			<span class={cn('comparison-values', RATE_GRID)}>
				<Metric from={scoreSample(rates.baseline)} to={scoreSample(rates.plugin)} />
			</span>
		</Pill>
	);
}
