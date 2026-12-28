import { formatRate } from '@ascendo/format';
import {
	conditionLabel,
	CONDITIONS,
	type Report,
	type Role,
	type RunRecord,
} from '@ascendo/reporter';
import { axisOf, type Axis } from '@ascendo/ui/axis.ts';
import { RATE_GRID } from '@ascendo/ui/charts.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { PassHatK, type Reliability } from '@ascendo/ui/role-reliability.tsx';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

const rateStyle = tv({
	variants: {
		condition: {
			baseline: 'justify-self-end text-muted-foreground',
			plugin: 'justify-self-start font-semibold text-foreground only:col-start-3',
		},
	},
});

/** The reliability of one role. */
export interface RoleCurves {
	/** One for each condition with two attempts in every case. Never empty. */
	readonly curves: readonly Reliability[];
	/** The axis of k that the conditions share. */
	readonly k: Axis;
	/** The deepest k of pass^k that every curve reaches. */
	readonly depth: number;
}

/**
 * The curves of one role. Roles never mix: a target must gain and a canary must hold. A condition
 * needs at least two attempts in every case of the role. With fewer, its two rates are both the pass
 * rate at k = 1 and tell nothing apart. Absent when no condition has them.
 */
export function reliabilityOf({ roles }: Pick<Report, 'roles'>, role: Role) {
	const summary = roles.find(({ role: summaryRole }) => summaryRole === role);
	if (typeof summary === 'undefined') return;

	const curves: Reliability[] = [];
	let deepest = 0;
	let depth = Number.POSITIVE_INFINITY;
	for (const condition of CONDITIONS) {
		const { passAtK: any, passHatK: every } = summary[condition];
		if (any.length < 2) continue;

		curves.push({ condition, label: conditionLabel(condition), any, every });
		deepest = Math.max(deepest, any.length);
		depth = Math.min(depth, every.length);
	}

	if (curves.length === 0) return;

	return { curves, k: kAxis(deepest), depth } satisfies RoleCurves;
}

/**
 * The conditions that a chart leaves out although some of their runs finished. An error or a stop then
 * left a case with fewer than two results. Canaries that skip their baseline have no such runs.
 */
export function hiddenConditions({ roles, runs, cases }: Pick<Report, 'roles' | 'runs' | 'cases'>) {
	const roleOf = new Map(cases.map(({ id, role }) => [id, role]));
	return CONDITIONS.filter(condition =>
		roles.some(({ role, ...summary }) => {
			const isDrawn = CONDITIONS.some(other => summary[other].passAtK.length >= 2);
			return (
				isDrawn &&
				summary[condition].passAtK.length < 2 &&
				runs.some(run => run.condition === condition && roleOf.get(run.case) === role)
			);
		}),
	);
}

/**
 * The axis of k. Up to a depth of 11, every k from 1 to the depth gets a tick because k only takes
 * whole values. A deeper axis widens to about five round steps, such as 0 to 30 by 5.
 */
function kAxis(depth: number) {
	return axisOf({ min: 1, max: depth, count: depth <= 11 ? depth - 1 : 5, format: String });
}

/** The rate of one condition at one k. */
interface ConditionRate {
	readonly condition: RunRecord['condition'];
	readonly rate: number;
}

/**
 * What a folded role says of its reliability: pass^k of each condition at the deepest k that both reached,
 * the strictest rate that the conditions share.
 */
export function AllPassPreview({ curves, depth }: Pick<RoleCurves, 'curves' | 'depth'>) {
	const rates = curves.reduce<ConditionRate[]>((reached, { condition, every }) => {
		const rate = every[depth - 1];
		if (typeof rate === 'number') reached.push({ condition, rate });
		return reached;
	}, []);
	return (
		<Pill
			kind={<PassHatK k={<mn>{depth}</mn>} />}
			tone="neutral"
			title={`The chance that all ${depth} attempts pass.`}
		>
			<span class={cn('comparison-values', RATE_GRID)}>
				<For each={rates}>
					{({ condition, rate }, index) => (
						<>
							<Show when={index() !== 0}>
								<span class="justify-self-center text-muted-foreground">{'→'}</span>
							</Show>
							<span class={rateStyle({ condition })}>{formatRate(rate)}</span>
						</>
					)}
				</For>
			</span>
		</Pill>
	);
}
