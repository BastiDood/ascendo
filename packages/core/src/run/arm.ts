export type Arm = 'plugin' | 'baseline';

/** The baseline arm omits the plugin entirely, so every input of the plugin is absent there. */
export function ofPluginArm<Value>(arm: Arm, value: Value) {
	switch (arm) {
		case 'plugin':
			return value;
		case 'baseline':
			break;
	}
}
