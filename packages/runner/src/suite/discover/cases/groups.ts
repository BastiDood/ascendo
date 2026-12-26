import { Memo } from '@ascendo/adapter/memo';
import { directoryOf } from '@ascendo/adapter/paths';

import {
	inheritGrading,
	type GradingDefaults,
	type GradingOverrides,
} from '#suite/discover/parse/index.ts';

/** Effective grading for each immediate parent, including Groups without a configuration file. */
export function parentGradingOf(
	suite: GradingDefaults,
	groups: ReadonlyMap<string, GradingOverrides>,
) {
	const effective = new Memo(gradingOf);
	return (id: string) => effective.get(directoryOf(id));

	function gradingOf(id: string): GradingDefaults {
		if (id === '') return suite;

		const parent = effective.get(directoryOf(id));
		const own = groups.get(id);
		return typeof own === 'undefined'
			? parent
			: inheritGrading(parent, own, `+cases/${id}/+config.ts`);
	}
}
