import {
	conditionLabel,
	CONDITIONS,
	type ComparedRoleSummary,
	type Report,
	type Role,
	type SuiteSummary,
} from '@ascendo/reporter';
import { axisOf, type Axis } from '@ascendo/ui/axis.ts';
import type { Reliability } from '@ascendo/ui/role-reliability.tsx';

const MIN_DEPTH = 2;

/** The Reliability of one Role. */
export interface RoleCurves {
	/** One for each Condition that covers the Role. Never empty. */
	readonly curves: readonly Reliability[];
	/** The axis of k that the Conditions share. */
	readonly k: Axis;
	/** The greatest k that every curve reaches. */
	readonly depth: number;
}

/** Show a Condition only when every Case in the Role has at least two Counted Runs. */
export function reliabilityOf({ roles }: Pick<Report, 'roles'>, role: Role) {
	const summary = roles.find(({ role: summaryRole }) => summaryRole === role);
	if (typeof summary === 'undefined') return;

	const curves: Reliability[] = [];
	let deepest = 0;
	let depth = Number.POSITIVE_INFINITY;
	for (const condition of CONDITIONS) {
		const measured = depthOf(summary[condition]);
		if (measured < MIN_DEPTH) continue;

		const { passAtK: any, passHatK: every } = summary[condition];
		curves.push({ condition, label: conditionLabel(condition), any, every });
		deepest = Math.max(deepest, measured);
		depth = Math.min(depth, measured);
	}

	if (curves.length === 0) return;
	return { curves, k: kAxis(deepest), depth } satisfies RoleCurves;
}

/**
 * Conditions of a Role with a chart and some Runs that fall short of full coverage.
 * A Canary Baseline that the Scheduler skipped entirely has no Runs.
 */
export function hiddenConditions({ roles, runs, cases }: Pick<Report, 'roles' | 'runs' | 'cases'>) {
	const roleOf = new Map(cases.map(({ id, role }) => [id, role]));
	return CONDITIONS.filter(condition =>
		roles.some(
			summary =>
				hasReliability(summary) &&
				depthOf(summary[condition]) < MIN_DEPTH &&
				runs.some(
					run => run.condition === condition && roleOf.get(run.case) === summary.role,
				),
		),
	);
}

function hasReliability(summary: ComparedRoleSummary) {
	for (const condition of CONDITIONS) {
		if (depthOf(summary[condition]) >= MIN_DEPTH) return true;
	}
	return false;
}

function depthOf({ excluded, passAtK, passHatK }: SuiteSummary) {
	return excluded.length > 0 ? 0 : Math.min(passAtK.length, passHatK.length);
}

/**
 * Through a depth of 11 every k gets a tick. A deeper axis uses about five round steps.
 */
function kAxis(depth: number) {
	return axisOf({ min: 1, max: depth, count: depth <= 11 ? depth - 1 : 5, format: String });
}
