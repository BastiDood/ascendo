import type { NonEmptyTuple } from 'type-fest';

import type { GradeContext, Assertion, AssertionResult } from '#contract/grade.ts';
import type { ServerCall, Trace } from '#contract/trace.ts';
import { AscendoError } from '#errors.ts';
import { assertion, assertionFrom, fail, pass, unavailable } from '#presets/assertion.ts';
import { gapReason, missing, selectAgents, type AgentSelector } from '#presets/scope.ts';
import { mergeSources, trace } from '#presets/selection.ts';

import {
	TOOL_EVIDENCE,
	type AgentPhase,
	type AgentToolOccurrence,
	type Matches,
	type ReceivedOccurrence,
	type ToolMatches,
} from './evidence.ts';

class InvalidToolSequenceError extends AscendoError {
	override readonly name = 'InvalidToolSequenceError';
	readonly source: 'agent' | 'server';
	readonly count: number;

	constructor(source: 'agent' | 'server', count: number) {
		super(
			source === 'agent'
				? '`inOrder` needs at least two `requested` or `completed` tool occurrences.'
				: 'Fake Server order needs at least two `received` occurrences.',
		);
		this.source = source;
		this.count = count;
	}
}

type Sequence<T> = readonly [T, T, ...T[]];

export interface ScopedOrder extends Assertion {
	readonly within: (scope: AgentSelector) => ScopedOrder;
}

/** Requires each step's result to be available to the agent when the next step starts. */
export function inOrder(...steps: Sequence<AgentToolOccurrence>) {
	if (validSequence(steps, 'requested', 'completed')) return causalOrder(steps, 'all');
	throw new InvalidToolSequenceError('agent', steps.length);
}

function causalOrder(steps: Sequence<AgentToolOccurrence>, within: AgentSelector): ScopedOrder {
	const sources = mergeSources(steps.values().flatMap(({ sources }) => sources));
	return Object.assign(
		assertionFrom(async context => {
			const { trace } = context;
			const selection = selectAgents(trace, within);
			if (typeof selection === 'undefined') return missing(trace, within);
			if (selection === 'all') return await causalSequence(context, steps);

			const results = await Promise.all(
				selection.values().map(async id => await causalSequence(context, steps, id)),
			);
			return orderedResult(trace, within, results);
		}, sources),
		{
			within(scope: AgentSelector) {
				return causalOrder(steps, scope);
			},
		},
	);
}

function orderedResult(trace: Trace, within: AgentSelector, results: Iterable<AssertionResult>) {
	let best: AssertionResult | undefined;
	for (const result of results) {
		if (result.value === true) return result;
		if (typeof best === 'undefined' || (best.value === false && result.value === null)) {
			best = result;
		}
	}

	if (typeof best === 'undefined') return missing(trace, within);
	if (best.value === null) return best;

	const gap = gapReason(trace, within);
	return typeof gap === 'undefined' ? best : unavailable(gap);
}

async function causalSequence(
	context: GradeContext,
	steps: Sequence<AgentToolOccurrence>,
	agentId?: string,
) {
	const matches = await Promise.all(
		steps.values().map(async step => await step[TOOL_EVIDENCE].select(context, agentId)),
	);
	return gradeOrder(
		{
			before: context.trace.before,
			couldBeBefore: (a, b) =>
				a !== b &&
				typeof a.order.end !== 'undefined' &&
				(typeof a.agentId === 'undefined' || typeof b.agentId === 'undefined'),
			place: ({ order }) => `#${order.start}`,
		},
		matches,
	);
}

/** Compares the acceptance of calls across Fake Servers and agents. */
export function inDispatchOrder(...steps: Sequence<ReceivedOccurrence>) {
	return serverOrder(steps, ({ dispatch: a }, { dispatch: b }) => a < b);
}

/** Requires a Fake Server to return the previous call before the next call is accepted. */
export function inReturnOrder(...steps: Sequence<ReceivedOccurrence>) {
	return serverOrder(steps, ({ returned }, { dispatch }) => returned < dispatch);
}

function serverOrder(
	steps: Sequence<ReceivedOccurrence>,
	before: OrderRelation<ServerCall>['before'],
) {
	if (!validSequence(steps, 'received')) {
		throw new InvalidToolSequenceError('server', steps.length);
	}

	return assertion({ trace }, async context => {
		const matches = await Promise.all(
			steps.values().map(async step => await step[TOOL_EVIDENCE].select(context)),
		);
		return gradeOrder({ before, place: ({ dispatch }) => `#${dispatch}` }, matches);
	});
}

/** Rejects incompatible occurrences when a Suite is loaded without type checking. */
function validSequence(
	steps: readonly unknown[],
	...phases: NonEmptyTuple<AgentPhase | 'received'>
) {
	return (
		steps.length >= 2 &&
		steps.every(step => {
			if (typeof step !== 'object' || step === null || !(TOOL_EVIDENCE in step)) return false;

			const evidence = step[TOOL_EVIDENCE];
			return (
				typeof evidence === 'object' &&
				evidence !== null &&
				'phase' in evidence &&
				phases.some(phase => phase === evidence.phase)
			);
		})
	);
}

/** How the uses of an order relate. Two uses can be unordered. */
interface OrderRelation<T> {
	readonly before: (a: T, b: T) => boolean;
	readonly couldBeBefore?: (a: T, b: T) => boolean;
	/** Where a use is, such as `#3`. */
	readonly place: (use: T) => string;
}

interface Reached<T> {
	readonly label: string;
	readonly confirmed: readonly T[];
	/** Includes the confirmed uses. */
	readonly possible: readonly T[];
}

/**
 * Every use of a step must follow a use of the preceding step. Other uses can come between
 * steps. A use that also matches an earlier step is exempt unless it can satisfy both positions.
 */
export function gradeOrder<T>(
	{ before, couldBeBefore, place }: OrderRelation<T>,
	steps: Iterable<ToolMatches<T>>,
) {
	const complete: Matches<T>[] = [];
	let chain = '';
	for (const step of steps) {
		if ('unavailable' in step) return unavailable(step.unavailable);
		if (typeof step.gap === 'undefined') {
			chain += complete.length === 0 ? step.label : ` -> ${step.label}`;
			complete.push(step);
		} else {
			return unavailable(step.gap);
		}
	}

	if (complete.length === 0) return fail('No steps specified.');

	const earlierConfirmed = new Set<T>();
	const earlierPossible = new Set<T>();
	let uncertain = false;
	let previous: Reached<T> | undefined;
	for (const [index, step] of complete.entries()) {
		const label = `step ${index + 1} (${step.label})`;
		const confirmed: T[] = [];
		const possible: T[] = [];
		for (const use of step.confirmed) {
			if (
				typeof previous === 'undefined' ||
				previous.confirmed.some(last => before(last, use))
			) {
				confirmed.push(use);
				possible.push(use);
				continue;
			}

			const couldFollow = previous.possible.some(
				last => before(last, use) || couldBeBefore?.(last, use) === true,
			);
			if (couldFollow) possible.push(use);
			if (earlierConfirmed.has(use)) continue;
			if (couldFollow || earlierPossible.has(use)) {
				uncertain = true;
				continue;
			}

			const late = previous.confirmed.find(last => before(use, last));
			return fail(
				typeof late === 'undefined'
					? `Nothing shows that ${label} at ${place(use)} came after ${previous.label}. The steps may have run in parallel or the agent may have been waiting for the result.`
					: `The tool uses must follow ${chain}. The use of ${label} at ${place(use)} came before ${previous.label} at ${place(late)}.`,
			);
		}

		for (const use of step.possible) {
			if (
				typeof previous === 'undefined' ||
				previous.possible.some(
					last => before(last, use) || couldBeBefore?.(last, use) === true,
				)
			) {
				possible.push(use);
			}
			if (
				typeof previous !== 'undefined' &&
				!earlierConfirmed.has(use) &&
				!previous.confirmed.some(last => before(last, use))
			) {
				uncertain = true;
			}
		}

		if (possible.length === 0) {
			const after = typeof previous === 'undefined' ? '' : ` after ${previous.label}`;
			return fail(`The tool uses must follow ${chain}. No use of ${label}${after}.`);
		}

		if (confirmed.length === 0) uncertain = true;

		for (const use of step.confirmed) earlierConfirmed.add(use);

		for (const use of step.possible) earlierPossible.add(use);
		previous = { label, confirmed, possible };
	}

	return uncertain
		? unavailable(`Incomplete evidence for the order of ${chain}.`)
		: pass(`The tool uses follow ${chain}.`);
}
