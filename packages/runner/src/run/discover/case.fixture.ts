import type { AdapterSettings } from '@ascendo/core';
import { assertion, pass } from '@ascendo/core/presets';

import type { Case, CaseFields, Judge, NamedGrader } from './case.ts';
import { discoveredCheck } from './check.fixture.ts';

const SETTINGS = {
	weight: 1,
	zeroOnFailure: false,
	blockOnFailure: false,
	reliability: null,
	resolution: null,
	comparisons: { minPassRateChange: null, maxPassRateDrop: null, maxEffectDrop: null },
};

export interface CaseFixture extends Partial<CaseFields> {
	readonly graders?: readonly NamedGrader[];
	readonly judges?: readonly Judge[];
	readonly after?: Case;
}

/** A Case with one passing Grader unless the test gives its own. */
export function caseOf({
	graders: [grader, ...graders] = [],
	judges: [judge, ...judges] = [],
	after,
	...fields
}: CaseFixture = {}): Case {
	const own = {
		id: 'refund',
		directory: '+cases/refund',
		prompt: 'Refund my last order.',
		overrides: new Map<string, AdapterSettings>([['stub', {}]]),
		harness: new Set(['stub']),
		role: 'target',
		triggers: { checked: [], expected: [] },
		world: [],
		plugins: [],
		...fields,
	} as const;
	const start = typeof after === 'undefined' ? {} : { after };

	return typeof judge === 'undefined'
		? { ...own, ...start, graders: [grader ?? checkOf('answer.ts'), ...graders], judges }
		: {
				...own,
				...start,
				graders: typeof grader === 'undefined' ? [] : [grader, ...graders],
				judges: [judge, ...judges],
			};
}

export function checkOf(id: string, grader: Partial<NamedGrader['grader']> = {}) {
	const check = discoveredCheck(assertion({}, () => pass('It passed.')));
	return { id, grader: { ...SETTINGS, cache: true, check, ...grader } } satisfies NamedGrader;
}

export function judgeOf(id: string, frontMatter: Partial<Judge['frontMatter']> = {}) {
	return {
		id,
		frontMatter: { ...SETTINGS, votes: 1, ...frontMatter },
		overrides: new Map([['stub', {}]]),
		rubric: 'Check the answer.',
	} satisfies Judge;
}
