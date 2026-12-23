import type { SizedVerdict } from '@ascendo/reporter';

/**
 * The distinct starts of a verdict whose cases share a first turn. Such cases can succeed or fail
 * together. Each first turn and each standalone case counts once.
 */
export function sharedStarts({
	cases,
	recordings,
	waves,
}: Pick<SizedVerdict, 'cases' | 'recordings' | 'waves'>) {
	if (typeof recordings === 'undefined' || recordings.largest === 1) return;

	const { cases: continued, roots, largest } = recordings;
	const shared = {
		starts: cases - continued + roots,
		cases,
		title: `Up to ${largest} cases share a first turn. They can succeed or fail together.`,
	};

	if (typeof waves === 'undefined') return { ...shared, state: 'unknown' as const };

	// The planner names the runs that would reach the target only when the starts allow it.
	const enough =
		waves.reason === 'reached' || ('needed' in waves && typeof waves.needed !== 'undefined');
	return enough
		? { ...shared, state: 'enough' as const }
		: {
				...shared,
				state: 'short' as const,
				title: `${shared.title} More runs cannot reach the precision target.`,
			};
}
