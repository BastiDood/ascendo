/** The conditions in the order that every report lists them: the reference first. */
export const CONDITIONS = ['baseline', 'plugin'] as const;

export type Condition = (typeof CONDITIONS)[number];

/** A condition as the glossary names it. */
export function conditionLabel(condition: Condition) {
	switch (condition) {
		case 'plugin':
			return 'Plugin';
		case 'baseline':
			return 'Baseline';
	}
}
