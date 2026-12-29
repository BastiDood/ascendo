import { axisOf } from '@ascendo/ui/axis.ts';
import { RoleReliability, type Reliability } from '@ascendo/ui/role-reliability.tsx';

const K = axisOf({ min: 1, max: 5, count: 4, format: String });
const CURVES = [
	{
		condition: 'baseline',
		label: 'Baseline',
		any: [0.8, 1, 1, 1, 1],
		every: [0.8, 0.6, 0.4, 0.2, 0],
	},
	{
		condition: 'plugin',
		label: 'Plugin',
		any: [0.8, 0.8, 0.8, 0.8, 0.8],
		every: [0.8, 0.8, 0.8, 0.8, 0.8],
	},
] satisfies readonly Reliability[];

export function ReliabilityExample() {
	return (
		<div class="not-prose @container my-4 rounded-lg border bg-card p-3 text-sm @sm:p-4">
			<RoleReliability curves={CURVES} x={K} />
		</div>
	);
}
