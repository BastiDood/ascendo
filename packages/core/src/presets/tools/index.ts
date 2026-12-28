import type { Get, JsonValue } from 'type-fest';

import type { GradeContext } from '#contract/grade.ts';
import type { Runtime } from '#contract/runtimes.ts';
import type { ServerName, Servers } from '#contract/servers.ts';
import type { CallRecord, RecordedCall } from '#contract/tool.ts';
import type { ServerCall, ToolStep, Trace } from '#contract/trace.ts';
import { countResult, occurrence, unavailable } from '#presets/assertion.ts';
import { match, type Expected, type Times } from '#presets/match.ts';
import {
	gapReason,
	isSelected,
	missing,
	selectAgents,
	type AgentSelector,
} from '#presets/scope.ts';
import { runtime, trace } from '#presets/selection.ts';

import {
	TOOL_EVIDENCE,
	type AgentPhase,
	type AgentToolOccurrence,
	type AgentEvidence,
	type Matches,
	type ReceivedOccurrence,
	type ReceivedEvidence,
	type ToolMatches,
} from './evidence.ts';

export { inOrder, inDispatchOrder, inReturnOrder } from './order.ts';

type ToolName<S extends ServerName> = S extends keyof Servers
	? Extract<keyof Servers[S]['tools'], string>
	: string;
type CallOf<S extends ServerName, N extends ToolName<S>> = S extends keyof Servers
	? RecordedCall<Get<Servers, [S, 'tools', N]>>
	: CallRecord<JsonValue, JsonValue>;

interface ServerTarget<S extends string = string, N extends string = string> {
	readonly server: S;
	readonly name: N;
}

interface RuntimeTools extends Readonly<Partial<Record<Runtime, string>>> {
	readonly server?: never;
	readonly name?: never;
}

/** The tool of each Runtime. A Runtime can have any name. */
type ToolsByRuntime = ReadonlyMap<string, string | undefined>;

type ToolTarget = string | RuntimeTools | ServerTarget;

interface Outcomes<Occurrence> {
	readonly successful: Occurrence;
	readonly failed: Occurrence;
}

interface ToolOutcomes<Phase extends AgentPhase>
	extends AgentToolOccurrence<Phase>, Outcomes<AgentToolOccurrence<Phase>> {
	readonly within: (scope: AgentSelector) => ToolOutcomes<Phase>;
}

interface ReceivedTool<Result> extends ReceivedOccurrence {
	readonly withResult: (expected: Expected<Result>) => ReceivedTool<Result>;
}

type SelectionOf<Call extends CallRecord<JsonValue, JsonValue>> = ServerToolSelection<
	Call['input'],
	Call['result']
>;

/** Selects a Runtime tool or a Tool of one Fake Server. */
export function tool<S extends ServerName, N extends ToolName<NoInfer<S>>>(
	target: ServerTarget<S, N>,
): SelectionOf<CallOf<S, N>>;
export function tool(target: string | RuntimeTools): ToolSelection<JsonValue>;
export function tool(target: ToolTarget) {
	return typeof target === 'string' || typeof target.server === 'undefined'
		? new ToolSelection(target)
		: new ServerToolSelection(target);
}

class ToolSelection<Input> {
	readonly #target: ToolTarget;
	readonly requested: ToolOutcomes<'requested'>;
	readonly completed: ToolOutcomes<'completed'>;

	constructor(target: ToolTarget, input?: Expected<Input>) {
		this.#target = target;
		const identity =
			typeof target !== 'string' && typeof target.server === 'undefined'
				? new Map(Object.entries(target))
				: new ResolvedTool(target);
		this.requested = agentTool('requested', identity, input);
		this.completed = agentTool('completed', identity, input);
	}

	withInput(expected: Expected<Input>) {
		return new ToolSelection<Input>(this.#target, expected);
	}
}

class ServerToolSelection<Input, Result> extends ToolSelection<Input> {
	readonly #server: ServerTarget;
	readonly received;

	constructor(target: ServerTarget, input?: Expected<Input>) {
		super(target, input);
		this.#server = target;
		this.received = receivedTool<Input, Result>(target, input);
	}

	override withInput(expected: Expected<Input>) {
		return new ServerToolSelection<Input, Result>(this.#server, expected);
	}
}

function receivedTool<Input, Result>(
	target: ServerTarget,
	input: Expected<Input> | undefined,
	result?: Expected<Result>,
) {
	const label = `Received \`${target.server}.${target.name}\``;
	const evidence: ReceivedEvidence = {
		phase: 'received',
		async select({ trace }) {
			const calls = serverCalls(trace, target);

			if (typeof input === 'undefined' && typeof result === 'undefined') {
				return { label, confirmed: calls.toArray(), possible: [] };
			}

			const candidates = calls.map(async call => {
				let issues: readonly string[];
				if (typeof input === 'undefined') {
					issues = await match(call.result, result, ['result']);
				} else if (typeof result === 'undefined') {
					issues = await match(call.input, input, ['input']);
				} else {
					const [args, output] = await Promise.all([
						match(call.input, input, ['input']),
						match(call.result, result, ['result']),
					]);
					issues = args.length === 0 ? output : [...args, ...output];
				}

				return { use: call, uncertain: false, issues };
			});

			return collectMatches(
				{ label, confirmed: [], possible: [] },
				await Promise.all(candidates),
			);
		},
	};

	const selection: ReceivedTool<Result> = Object.assign(
		occurrence(
			async (context, times) => {
				const matches = await evidence.select(context);
				return countMatches(matches, times);
			},
			[trace],
		),
		{
			[TOOL_EVIDENCE]: evidence,
			withResult(expected: Expected<Result>) {
				return receivedTool<Input, Result>(target, input, expected);
			},
		},
	);
	return selection;
}

function agentTool<Phase extends AgentPhase, Input>(
	phase: Phase,
	identity: ToolsByRuntime | ResolvedTool,
	input: Expected<Input> | undefined,
) {
	const sources = identity instanceof ResolvedTool ? [trace] : [trace, runtime];
	return outcomes(phase, scope => ({
		phase,
		sources,
		async select(context, agentId) {
			const resolved =
				identity instanceof ResolvedTool ? identity : resolveTool(identity, context);
			return 'unavailable' in resolved
				? resolved
				: await agentMatches(context.trace, resolved, {
						...scope,
						input,
						agentId,
					});
		},
	}));
}

function resolveTool(tools: ToolsByRuntime, { runtime }: Pick<GradeContext, 'runtime'>) {
	const name = tools.get(runtime);
	return typeof name === 'undefined'
		? { unavailable: `No tool of \`${runtime}\` is mapped for ${mappedNames(tools)}.` }
		: new ResolvedTool(name);
}

interface ToolIdentity {
	readonly label: string;
	readonly accepts: (step: ToolStep) => boolean;
}

class ResolvedTool implements ToolIdentity {
	readonly label: string;
	readonly accepts: (step: ToolStep) => boolean;

	constructor(target: string | ServerTarget) {
		if (typeof target === 'string') {
			this.label = `\`${target}\``;
			this.accepts = step => step.name === target;
		} else {
			this.label = `\`${target.server}.${target.name}\``;
			this.accepts = step => isTool(step, target);
		}
	}
}

function mappedNames(tools: ToolsByRuntime) {
	const names = tools
		.values()
		.filter(name => typeof name !== 'undefined')
		.map(name => `\`${name}\``)
		.toArray();
	return names.length === 0 ? 'the selected tool' : names.join(' or ');
}

/** Selects completed operations that read a file. The path is relative to the Workspace. */
export function read(path?: string) {
	const identity: ToolIdentity =
		typeof path === 'undefined'
			? {
					label: 'read of a file',
					accepts: ({ reads }) => typeof reads !== 'undefined' && reads.length > 0,
				}
			: { label: `read \`${path}\``, accepts: ({ reads }) => reads?.includes(path) === true };

	return outcomes('completed', scope => ({
		phase: 'completed',
		sources: [trace],
		select: async ({ trace }, agentId) =>
			await agentMatches(trace, identity, { ...scope, agentId }),
	}));
}

function outcomes<Phase extends AgentPhase>(
	phase: Phase,
	evidenceOf: (scope: AgentEventScope<Phase>) => AgentEvidence<Phase>,
	within: AgentSelector = 'all',
) {
	const outcomesForScope: ToolOutcomes<Phase> = Object.assign(
		agentOccurrence(evidenceOf, { phase, within }),
		{
			successful: agentOccurrence(evidenceOf, { phase, within, success: true }),
			failed: agentOccurrence(evidenceOf, { phase, within, success: false }),
			within(scope: AgentSelector) {
				return outcomes(phase, evidenceOf, scope);
			},
		},
	);
	return outcomesForScope;
}

function agentOccurrence<Phase extends AgentPhase>(
	evidenceOf: (scope: AgentEventScope<Phase>) => AgentEvidence<Phase>,
	scope: AgentEventScope<Phase>,
) {
	const evidence = evidenceOf(scope);
	return Object.assign(
		occurrence(async (context, times) => {
			const matches = await evidence.select(context);
			return countMatches(matches, times);
		}, evidence.sources),
		{
			[TOOL_EVIDENCE]: evidence,
			within(within: AgentSelector) {
				return agentOccurrence(evidenceOf, { ...scope, within });
			},
		},
	);
}

function countMatches<T>(found: ToolMatches<T>, times?: Times) {
	if ('unavailable' in found) return unavailable(found.unavailable);

	const { label, confirmed, possible, gap, closest } = found;
	const minimum = confirmed.length;
	const maximum =
		typeof gap === 'undefined' ? minimum + possible.length : Number.POSITIVE_INFINITY;
	const result = countResult(label, minimum, maximum, times);
	if (result.value === null && typeof gap !== 'undefined') {
		return unavailable(`${result.rationale} ${gap}`);
	}

	return typeof closest === 'undefined' || result.value !== false
		? result
		: { ...result, rationale: `${result.rationale} Closest mismatch: ${closest.join('. ')}.` };
}

async function agentMatches<Input>(
	trace: Trace,
	{ label, accepts }: ToolIdentity,
	{ phase, within, input, success, agentId }: ToolFilters<Input>,
) {
	const selection = selectAgents(trace, within);
	if (typeof selection === 'undefined') {
		const { rationale } = missing(trace, within);
		return { unavailable: rationale };
	}

	const name = `${phase === 'requested' ? 'Requested' : 'Completed'} ${label}`;
	const unscoped = typeof agentId === 'undefined';
	if (!unscoped && !isSelected(selection, agentId)) {
		return { label: name, confirmed: [], possible: [] };
	}

	const confirmed: ToolStep[] = [];
	const possible: ToolStep[] = [];
	const candidates: Promise<Candidate<ToolStep>>[] = [];
	for (const step of trace.transcript) {
		if (step.type !== 'tool' || step[phase] !== true || !accepts(step)) continue;

		let uncertain = false;
		if (typeof step.agentId === 'undefined') {
			uncertain = selection !== 'all' || !unscoped;
		} else if (unscoped ? !isSelected(selection, step.agentId) : step.agentId !== agentId) {
			continue;
		}

		if (typeof step.success === 'undefined') {
			uncertain ||= typeof success !== 'undefined';
		} else if (typeof success !== 'undefined' && step.success !== success) {
			continue;
		}

		if (typeof input === 'undefined') {
			if (uncertain) possible.push(step);
			else confirmed.push(step);
		} else {
			candidates.push(matchInput(step, uncertain, input));
		}
	}

	const scope = unscoped ? within : { agentId };
	const gap = gapReason(trace, scope);
	const matches = { label: name, confirmed, possible, gap };
	return candidates.length === 0
		? matches
		: collectMatches(matches, await Promise.all(candidates));
}

async function matchInput<Input>(use: ToolStep, uncertain: boolean, input: Expected<Input>) {
	if (typeof use.input === 'undefined') return { use, uncertain: true, issues: [] };

	const issues = await match(use.input, input, ['input']);
	return { use, uncertain, issues };
}

interface Collected<T> extends Matches<T> {
	readonly confirmed: T[];
	readonly possible: T[];
	closest?: readonly string[];
}

function collectMatches<T>(matches: Collected<T>, values: Iterable<Candidate<T>>) {
	const { confirmed, possible } = matches;
	for (const { use, uncertain, issues } of values) {
		if (issues.length === 0) {
			if (uncertain) possible.push(use);
			else confirmed.push(use);
		} else if (
			typeof matches.closest === 'undefined' ||
			issues.length < matches.closest.length
		) {
			matches.closest = issues;
		}
	}

	return matches;
}

/** The calls that a Fake Server received for one Tool in the order of their acceptance. */
export function callsTo<S extends Extract<keyof Servers, string>, N extends ToolName<S>>(
	trace: Pick<Trace, 'transcript'>,
	server: S,
	name: N,
) {
	const calls = serverCalls(trace, { server, name }).toArray();
	return calls.sort(({ dispatch: a }, { dispatch: b }) => a - b);
}

/** The Fake Server records input and result according to the matched Tool manifest. */
function serverCalls<S extends ServerName, N extends ToolName<S>>(
	trace: Pick<Trace, 'transcript'>,
	target: ServerTarget<S, N>,
): Generator<CallOf<S, N>>;
function serverCalls(trace: Pick<Trace, 'transcript'>, target: ServerTarget): Generator<ServerCall>;
function* serverCalls({ transcript }: Pick<Trace, 'transcript'>, target: ServerTarget) {
	for (const step of transcript) {
		if (step.type !== 'tool' || typeof step.call === 'undefined') continue;
		if (isTool(step, target)) yield step.call;
	}
}

function isTool({ mcp }: Pick<ToolStep, 'mcp'>, { server, name }: ServerTarget) {
	return mcp?.server === server && mcp.tool === name;
}

interface AgentEventScope<Phase extends AgentPhase> {
	readonly phase: Phase;
	readonly within: AgentSelector;
	readonly success?: boolean | undefined;
}

interface ToolFilters<Input> extends AgentEventScope<AgentPhase> {
	readonly input?: Expected<Input> | undefined;
	/** A scoped order evaluates the entire sequence in each selected agent separately. */
	readonly agentId?: string | undefined;
}

interface Candidate<T> {
	readonly use: T;
	readonly uncertain: boolean;
	readonly issues: readonly string[];
}
