export type Condition = 'baseline' | 'plugin';

/** The baseline condition omits the plugin entirely, so every input of the plugin is absent there. */
export function ofPluginCondition<Value>(condition: Condition, value: Value) {
	switch (condition) {
		case 'baseline':
			break;
		case 'plugin':
			return value;
	}
}
