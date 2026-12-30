import { assertionFrom, pass, fail } from './assertion.ts';
import { trace } from './selection.ts';
import { TextSelection } from './text.ts';

export {
	type Assertion,
	type AssertionResult,
	type Metric,
	type MetricResult,
} from '#contract/grade.ts';
export { agent, skill } from './agents.ts';
export type { AgentSelector } from './scope.ts';
export {
	metric,
	measured,
	threshold,
	and,
	or,
	not,
	assertion,
	unavailable,
	type Occurrence,
} from './assertion.ts';
export { pass, fail };
export type { Expected, Predicate, Range, Times } from './match.ts';
export { database, databases, runtime, workspace } from './selection.ts';
export { trace };
export { inDispatchOrder, inOrder, inReturnOrder, callsTo, read, tool } from './tools/index.ts';
export { file, FILES as files, workspacePath } from './workspace.ts';
export type { TextSelection };
export type { ParsedSelection } from './text.ts';

const REPLY = new TextSelection(
	'The final reply',
	assertionFrom(
		({ trace }) =>
			typeof trace.reply === 'undefined'
				? fail('The final reply is absent.')
				: pass('The final reply exists.'),
		[trace],
	),
	({ trace }) => trace.reply,
);

export { REPLY as reply };
