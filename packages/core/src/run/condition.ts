/** The conditions in the order that every report lists them: the reference first. */
export const CONDITIONS = ['baseline', 'plugin'] as const;

export type Condition = (typeof CONDITIONS)[number];
