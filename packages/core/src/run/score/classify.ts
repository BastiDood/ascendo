export type TaskClass =
	| 'REGRESSION'
	| 'FLAKY'
	| 'INCONCLUSIVE'
	| 'INERT'
	| 'IMPROVEMENT'
	| 'DECISIVE';

export interface ArmOutcome {
	/** Runs that count: completed, without session errors, and with every expected trigger. */
	readonly usable: number;
	readonly passes: number;
}

/** Compares the pass rate with the plugin (`p`) against the pass rate without it (`q`). */
export function classify(plugin: ArmOutcome, baseline: ArmOutcome): TaskClass {
	if (plugin.usable === 0 || baseline.usable === 0) return 'INCONCLUSIVE';

	const p = plugin.passes / plugin.usable;
	const q = baseline.passes / baseline.usable;
	if (p !== 1) return p > q ? 'FLAKY' : 'REGRESSION';
	switch (q) {
		case 0:
			return 'DECISIVE';
		case 1:
			return 'INERT';
	}
	return 'IMPROVEMENT';
}

/** The most severe class is 0, so that sorting by it puts the tasks that need work first. */
export function severityOf(taskClass: TaskClass) {
	switch (taskClass) {
		case 'REGRESSION':
			return 0;
		case 'FLAKY':
			return 1;
		case 'INCONCLUSIVE':
			return 2;
		case 'INERT':
			return 3;
		case 'IMPROVEMENT':
			return 4;
		case 'DECISIVE':
			return 5;
	}
}
