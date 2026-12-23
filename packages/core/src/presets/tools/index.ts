import type { Get, IsNever, JsonValue } from 'type-fest';

import type { Runtime } from '#contract/runtimes.ts';
import type { Servers } from '#contract/servers.ts';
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

import {
	TOOL_EVIDENCE,
	type AgentPhase,
	type AgentToolOccurrence,
	type AgentEvidence,
	type ReceivedOccurrence,
	type ReceivedEvidence,
	type ToolMatches,
} from './evidence.ts';

export { inOrder, inDispatchOrder, inReturnOrder } from './order.ts';

type ServerName = IsNever<keyof Servers> extends true ? string : Extract<keyof Servers, string>;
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

type ToolTarget = string | RuntimeTools | ServerTarget;

interface ToolOutcomes<Phase extends AgentPhase> extends AgentToolOccurrence<Phase> {
	readonly successful: AgentToolOccurrence<Phase>;
	readonly failed: AgentToolOccurrence<Phase>;
	readonly within: (scope: AgentSelector) => ToolOutcomes<Phase>;
}

interface ReceivedTool<Result> extends ReceivedOccurrence {
	readonly withResult: (expected: Expected<Result>) => ReceivedTool<Result>;
}

/** Selects a Runtime tool or a Tool of one Fake Server. */
export function tool<S extends ServerName, N extends ToolName<NoInfer<S>>>(
	target: ServerTarget<S, N>,
): ServerToolSelection<CallOf<S, N>['input'], CallOf<S, N>['result']>;
export function tool(target: string | RuntimeTools): ToolSelection<JsonValue>;
export function tool(target: ToolTarget) {
	return typeof target !== 'string' && typeof target.server === 'string'
		? new ServerToolSelection(target)
		: new ToolSelection(target);
}

class ToolSelection<Input> {
	readonly #target: ToolTarget;
	readonly requested: ToolOutcomes<'requested'>;
	readonly completed: ToolOutcomes<'completed'>;

	constructor(target: ToolTarget, input?: unknown) {
		this.#target = target;
		this.requested = agentTool('requested', target, input);
		this.completed = agentTool('completed', target, input);
	}

	withInput(expected: Expected<Input>) {
		return new ToolSelection<Input>(this.#target, expected);
	}
}

class ServerToolSelection<Input, Result> extends ToolSelection<Input> {
	readonly #server: ServerTarget;
	readonly received: ReceivedTool<Result>;

	constructor(target: ServerTarget, input?: unknown) {
		super(target, input);
		this.#server = target;
		this.received = receivedTool(target, { input });
	}

	override withInput(expected: Expected<Input>) {
		return new ServerToolSelection<Input, Result>(this.#server, expected);
	}
}

function receivedTool(
	target: ServerTarget,
	{ input, result }: ServerExpectations,
): ReceivedTool<unknown> {
	const label = `Received \`${target.server}.${target.name}\``;
	const evidence: ReceivedEvidence = {
		phase: 'received',
		async select({ trace }) {
			const calls = serverCalls(trace, target);

			if (typeof input === 'undefined' && typeof result === 'undefined') {
				return { label, confirmed: calls.toArray(), possible: [] };
			}

			const candidates = calls.map(async call => {
				const checks: Promise<readonly string[]>[] = [];
				if (typeof input !== 'undefined') checks.push(match(call.input, input, ['input']));
				if (typeof result !== 'undefined') {
					checks.push(match(call.result, result, ['result']));
				}

				const issues = await Promise.all(checks);
				return { use: call, uncertain: false, issues: issues.flat() };
			});

			return collectMatches(label, await Promise.all(candidates));
		},
	};

	return Object.assign(
		occurrence(async (context, times) => countMatches(await evidence.select(context), times)),
		{
			[TOOL_EVIDENCE]: evidence,
			withResult(expected: unknown) {
				return receivedTool(target, { input, result: expected });
			},
		},
	);
}

function agentTool<Phase extends AgentPhase>(phase: Phase, target: ToolTarget, input: unknown) {
	return outcomes(phase, scope => ({
		phase,
		async select({ runtime, trace }, agentId) {
			const resolved =
				typeof target !== 'string' && typeof target.server === 'undefined'
					? target[runtime]
					: target;
			return typeof resolved === 'undefined'
				? { unavailable: `No tool of \`${runtime}\` is mapped for ${mappedNames(target)}.` }
				: await agentMatches(trace, new ResolvedTool(resolved), {
						...scope,
						input,
						agentId,
					});
		},
	}));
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

function mappedNames(target: ToolTarget) {
	const names = Object.values(target)
		.values()
		.filter(value => typeof value === 'string')
		.map(name => `\`${name}\``)
		.toArray();
	return names.length === 0 ? 'the selected tool' : names.join(' or ');
}

/** Selects completed operations that read a file. The path is relative to the Workspace. */
export function read(path?: string) {
	const label = typeof path === 'string' ? `read \`${path}\`` : 'read of a file';
	return outcomes('completed', scope => ({
		phase: 'completed',
		select: async ({ trace }, agentId) =>
			await agentMatches(
				trace,
				{
					label,
					accepts: ({ reads }) =>
						typeof path === 'string'
							? reads?.includes(path) === true
							: (reads?.length ?? 0) > 0,
				},
				{ ...scope, agentId },
			),
	}));
}

function outcomes<Phase extends AgentPhase>(
	phase: Phase,
	evidenceOf: (scope: AgentEventScope<Phase>) => AgentEvidence<Phase>,
	within: AgentSelector = 'all',
): ToolOutcomes<Phase> {
	return Object.assign(agentOccurrence(evidenceOf, { phase, within }), {
		successful: agentOccurrence(evidenceOf, { phase, within, success: true }),
		failed: agentOccurrence(evidenceOf, { phase, within, success: false }),
		within(scope: AgentSelector) {
			return outcomes(phase, evidenceOf, scope);
		},
	});
}

function agentOccurrence<Phase extends AgentPhase>(
	evidenceOf: (scope: AgentEventScope<Phase>) => AgentEvidence<Phase>,
	scope: AgentEventScope<Phase>,
): AgentToolOccurrence<Phase> {
	const evidence = evidenceOf(scope);
	return Object.assign(
		occurrence(async (context, times) => countMatches(await evidence.select(context), times)),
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
	if (result.value === null && typeof gap === 'string') {
		return unavailable(`${result.rationale} ${gap}`);
	}

	return result.value === false && typeof closest !== 'undefined'
		? { ...result, rationale: `${result.rationale} Closest mismatch: ${closest.join('. ')}.` }
		: result;
}

async function agentMatches(
	trace: Trace,
	{ label, accepts }: ToolIdentity,
	{ phase, within, input, success, agentId }: ToolFilters,
) {
	const selection = selectAgents(trace, within);
	if (typeof selection === 'undefined') {
		const { rationale } = missing(trace, within);
		return { unavailable: rationale };
	}

	const name = `${phase === 'requested' ? 'Requested' : 'Completed'} ${label}`;

	if (typeof agentId === 'string' && !isSelected(selection, agentId)) {
		return { label: name, confirmed: [], possible: [] };
	}

	const confirmed: ToolStep[] = [];
	const possible: ToolStep[] = [];
	const candidates: Promise<Candidate<ToolStep>>[] = [];
	for (const step of trace.transcript) {
		if (step.type !== 'tool' || step[phase] !== true || !accepts(step)) continue;

		const unassigned = typeof step.agentId === 'undefined';
		if (!unassigned) {
			if (!isSelected(selection, step.agentId)) continue;
			if (typeof agentId === 'string' && step.agentId !== agentId) continue;
		}

		if (
			typeof success === 'boolean' &&
			typeof step.success === 'boolean' &&
			success !== step.success
		) {
			continue;
		}

		const unknownStatus = typeof success === 'boolean' && typeof step.success === 'undefined';
		const unknownAgent = unassigned && (selection !== 'all' || typeof agentId === 'string');
		const uncertain = unknownStatus || unknownAgent;

		if (typeof input === 'undefined') {
			if (uncertain) possible.push(step);
			else confirmed.push(step);
		} else {
			candidates.push(matchInput(step, uncertain, input));
		}
	}

	const scope = typeof agentId === 'string' ? { agentId } : within;
	const gap = gapReason(trace, scope);
	return typeof input === 'undefined'
		? { label: name, confirmed, possible, gap }
		: collectMatches(name, await Promise.all(candidates), gap);
}

async function matchInput(use: ToolStep, uncertain: boolean, input: unknown) {
	if (typeof use.input === 'undefined') return { use, uncertain: true, issues: [] };

	const issues = await match(use.input, input, ['input']);
	return { use, uncertain, issues };
}

function collectMatches<T>(label: string, values: readonly Candidate<T>[], gap?: string) {
	const confirmed: T[] = [];
	const possible: T[] = [];
	let closest: readonly string[] | undefined;
	for (const { use, uncertain, issues } of values) {
		if (issues.length === 0) {
			if (uncertain) possible.push(use);
			else confirmed.push(use);
		} else if (typeof closest === 'undefined' || issues.length < closest.length) {
			closest = issues;
		}
	}

	return typeof closest === 'undefined'
		? { label, confirmed, possible, gap }
		: { label, confirmed, possible, gap, closest };
}

/** The calls that a Fake Server received for one Tool in the order of their acceptance. */
export function callsTo<S extends Extract<keyof Servers, string>, N extends ToolName<S>>(
	trace: Pick<Trace, 'transcript'>,
	server: S,
	name: N,
) {
	const calls = [...serverCalls(trace, { server, name })];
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
		if (step.type === 'tool' && typeof step.call !== 'undefined' && isTool(step, target)) {
			yield step.call;
		}
	}
}

function isTool({ mcp }: ToolStep, { server, name }: ServerTarget) {
	return mcp?.server === server && mcp.tool === name;
}

interface ServerExpectations {
	readonly input?: unknown;
	readonly result?: unknown;
}

interface AgentEventScope<Phase extends AgentPhase> {
	readonly phase: Phase;
	readonly within: AgentSelector;
	readonly success?: boolean | undefined;
}

interface ToolFilters extends AgentEventScope<AgentPhase> {
	readonly input?: unknown;
	/** A scoped order evaluates the entire sequence in each selected agent separately. */
	readonly agentId?: string | undefined;
}

interface Candidate<T> {
	readonly use: T;
	readonly uncertain: boolean;
	readonly issues: readonly string[];
}
