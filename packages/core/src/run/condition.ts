/** The conditions in the order that every report lists them: the reference first. */
export const CONDITIONS = ['baseline', 'plugin'] as const;

export type Condition = (typeof CONDITIONS)[number];

/** The baseline condition omits the plugin entirely, so every input of the plugin is absent there. */
export function ofPluginCondition<Value>(condition: Condition, value: Value) {
	switch (condition) {
		case 'baseline':
			break;
		case 'plugin':
			return value;
	}
}
