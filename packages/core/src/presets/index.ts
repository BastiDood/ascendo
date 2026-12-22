import { greatest, least } from 'd3-array';
import type { JsonValue, ValueOf } from 'type-fest';

import type { GradeContext, Score, WorkspaceChange } from '#contract/grade.ts';
import type { Runtime } from '#contract/runtimes.ts';
import type { Servers } from '#contract/servers.ts';
import type { RecordedCall } from '#contract/tool.ts';
import type { ServerCall, Step, ToolStep, Trace } from '#contract/trace.ts';

import { hasGap, isSelected, missing, selectAgents, type AgentSelector } from './agents.ts';
import {
	boundsOf,
	describeBounds,
	match,
	withinBounds,
	type Bounds,
	type Expected,
	type Path,
	type Times,
} from './match.ts';
import { gradeOrder, type OrderedStep } from './order.ts';

export type { AgentSelector } from './agents.ts';
export type { Expected, Predicate, Range, Times } from './match.ts';

export interface ReplyMatchesOptions {
	readonly pattern: RegExp;
}

/** Scores 1 when the final reply matches the pattern. */
export function replyMatches({ pattern }: ReplyMatchesOptions) {
	return ({ trace: { reply } }: GradeContext) => ({
		// `test` would advance `lastIndex` of a global or sticky pattern across runs.
		score: Number(typeof reply === 'string' && reply.search(pattern) !== -1),
		rationale: `The reply must match \`/${pattern.source}/${pattern.flags}\`.`,
	});
}

type ToolName<Server extends keyof Servers> = Extract<keyof Servers[Server]['tools'], string>;

type CallOf<
	Server extends keyof Servers,
	Tool extends keyof Servers[Server]['tools'],
> = RecordedCall<Servers[Server]['tools'][Tool]>;

export interface ServerReceivedToolCallOptions<
	Server extends keyof Servers,
	Tool extends ToolName<Server>,
> {
	readonly server: Server;
	readonly tool: Tool;
	readonly input?: Expected<CallOf<Server, Tool>['input']>;
	readonly result?: Expected<CallOf<Server, Tool>['result']>;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/** Scores 1 when the number of matching calls of a fake tool satisfies `times`. */
export function serverReceivedToolCall<
	Server extends keyof Servers,
	Tool extends ToolName<Server>,
>({ server, tool, input, result, times }: ServerReceivedToolCallOptions<Server, Tool>) {
	return async ({ trace }: GradeContext) => {
		const candidates = await Promise.all(
			callsTo(trace, server, tool).map(async ({ input: given, result: returned }) => {
				const issues = await Promise.all([
					issuesOf(given, ['input'], input),
					issuesOf(returned, ['result'], result),
				]);
				return issues.flat();
			}),
		);

		return grade(`\`${String(server)}.${tool}\``, boundsOf(times), candidates);
	};
}

/** The calls that one Fake Server got for one Tool in the order of their acceptance. */
export function callsTo<Server extends keyof Servers, Tool extends ToolName<Server>>(
	trace: Pick<Trace, 'transcript'>,
	server: Server,
	tool: Tool,
) {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the manifest of the tool types both
	return serverCalls(trace, server, tool) as unknown as readonly CallOf<Server, Tool>[];
}

export interface AgentUsedOptions {
	/** Omit to count every subagent, including those without a reported name. */
	readonly agent?: string;
	readonly times?: Times;
	/** Select the parents whose direct children count. */
	readonly within?: AgentSelector;
}

/** Counts distinct subagents. Resuming one does not start another one. */
export function agentUsed({ agent, times, within = 'all' }: AgentUsedOptions = {}) {
	return ({ trace }: Pick<GradeContext, 'trace'>) => {
		const selection = selectAgents(trace, within);
		if (typeof selection === 'undefined') return missing(trace);

		const { agents, gaps, main } = trace;
		const { max } = boundsOf(times);
		if (
			Number.isFinite(max) &&
			gaps.some(gap => {
				if (!('agentId' in gap)) return gap.kind === 'unknown-agent';

				const child = agents.get(gap.agentId);
				return (
					typeof child?.name === 'undefined' &&
					(typeof child?.parentId === 'undefined' ||
						isSelected(selection, child.parentId))
				);
			})
		) {
			return missing(trace);
		}

		let count = 0;
		for (const { id, name, parentId } of agents.values()) {
			if (id === main || (typeof agent !== 'undefined' && name !== agent)) continue;
			if (isSelected(selection, parentId)) ++count;
		}
		return countObserved(
			trace,
			within,
			typeof agent === 'undefined' ? 'Subagent' : `Agent \`${agent}\``,
			count,
			times,
		);
	};
}

export interface FileChangedOptions {
	readonly path: string;
	readonly status?: WorkspaceChange['status'];
}

export function fileChanged({ path, status }: FileChangedOptions) {
	return ({ workspace }: GradeContext) => {
		const change = workspace.changes.find(file => file.path === path);
		return {
			score: Number(
				typeof change !== 'undefined' &&
					(typeof status === 'undefined' || change.status === status),
			),
			rationale: `\`${path}\` was ${change?.status ?? 'unchanged'}.`,
		};
	};
}

export interface SkillUsedOptions {
	readonly within?: AgentSelector;
	/** The plugin under test of the skill. Without it, `skill` is the whole name that the harness wrote for any other skill. */
	readonly plugin?: string;
	readonly skill: string;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/**
 * Scores 1 when the number of runs of `skill` satisfies `times`. A run is any run of the skill that
 * the harness reports of any agent, subagents included.
 */
export function skillUsed({ plugin, skill, times, within = 'all' }: SkillUsedOptions) {
	const label = typeof plugin === 'undefined' ? skill : `${plugin}:${skill}`;
	return ({ trace }: Pick<GradeContext, 'trace'>) => {
		const selection = selectAgents(trace, within);
		if (typeof selection === 'undefined') return missing(trace);

		let count = 0;
		for (const { id, skills } of trace.agents.values()) {
			if (!isSelected(selection, id)) continue;
			for (const run of skills) {
				if (run.plugin === plugin && run.name === skill) ++count;
			}
		}
		return countObserved(trace, within, `Skill \`${label}\``, count, times);
	};
}

type ToolTarget = RuntimeTool | ServerStep;

export type AgentRequestedToolOptions = CountOptions<ToolTarget>;

/** Scores 1 when the number of matching requests for a harness tool satisfies `times`. */
export function agentRequestedTool(options: AgentRequestedToolOptions) {
	const { label, accepts } = toolSelector(options);
	return async ({ trace }: Pick<GradeContext, 'trace'>) =>
		await countTools(
			trace,
			`\`${label}\``,
			options,
			step => isRequested(step) && accepts(step),
		);
}
/** A request for a fake tool as one step of `agentRequestedToolsInOrder`. */
interface ServerStepOf<Server extends keyof Servers, Tool extends ToolName<Server>> {
	readonly server: Server;
	readonly tool: Tool;
	readonly input?: Expected<CallOf<Server, Tool>['input']>;
}

/** A call of any fake tool while `asc sync` has typed no server. */
interface LooseServerStep {
	readonly server: string;
	readonly tool: string;
	readonly input?: Expected<JsonValue>;
}

/** A step that calls one tool of a fake server. Every Runtime names it alike. */
export type ServerStep = [keyof Servers] extends [never]
	? LooseServerStep
	: ValueOf<{
			readonly [Server in keyof Servers]: ValueOf<{
				readonly [Tool in ToolName<Server>]: ServerStepOf<Server, Tool>;
			}>;
		}>;

/** A built-in tool of one Runtime, such as `Write` of Claude Code. */
export interface RuntimeTool {
	readonly server?: never;
	readonly tool: string;
	readonly input?: Expected<JsonValue>;
}

/**
 * A step that uses a built-in tool. Each key names the tool for one Runtime. An example is
 * `{ claude: 'Edit', codex: 'apply_patch' }`. A missing mapping cannot satisfy the step.
 */
export interface RuntimeStep extends Readonly<Partial<Record<Runtime, string | RuntimeTool>>> {
	readonly tool?: never;
	readonly server?: never;
}

type Filtered<Target> = Target & ToolFilter;
export type OrderStep = Filtered<ToolTarget> | RuntimeStep;

export interface AgentRequestedToolsInOrderOptions {
	readonly steps: readonly OrderStep[];
	readonly within?: AgentSelector;
}

/**
 * Scores 1 when the requests match `steps` in order. The agent must have had the result of a step
 * before it asked for the next one. A selection other than `all` must satisfy the entire sequence in one
 * agent.
 */
export function agentRequestedToolsInOrder({
	steps,
	within = 'all',
}: AgentRequestedToolsInOrderOptions) {
	return async ({ runtime, trace }: Pick<GradeContext, 'runtime' | 'trace'>) =>
		await gradeWithin(
			trace,
			within,
			async transcript =>
				await gradeTools(trace, runtime, steps, async step => {
					let target: Filtered<ToolTarget>;
					if (typeof step.tool === 'string') {
						target = step;
					} else {
						const mapped = step[runtime];
						if (typeof mapped === 'undefined') return { names: namedTools(step) };
						target = typeof mapped === 'string' ? { tool: mapped } : mapped;
					}

					const { label, accepts } = toolSelector(target);
					return {
						names: [label],
						matches: await matchingTools(
							transcript,
							tool => isRequested(tool) && accepts(tool),
							target,
						),
					};
				}),
		);
}

/** The tools that a step names for every Runtime, such as `Edit` and `apply_patch`. */
function namedTools(step: RuntimeStep) {
	return Object.values(step).reduce<string[]>((names, entry) => {
		if (typeof entry !== 'undefined') {
			names.push(typeof entry === 'string' ? entry : entry.tool);
		}
		return names;
	}, []);
}

function isRequested({ requested }: ToolStep) {
	return requested === true;
}

interface ReadStep {
	readonly action: 'read';
	readonly path?: string;
	readonly tool?: never;
	readonly server?: never;
	readonly input?: never;
}

interface ToolFilter {
	readonly success?: boolean;
}

interface ToolCount extends ToolFilter {
	readonly within?: AgentSelector;
	readonly times?: Times;
}

type CountOptions<T> = T & ToolCount;

type ExecutionTarget<Options> = (ReadStep | ToolTarget) & Options;

export type ExecutionStep = ExecutionTarget<ToolFilter>;

export type ToolExecutionCompletedOptions = ExecutionTarget<ToolCount>;

/** Counts completed operations. One command can read several files but counts only once. */
export function toolExecutionCompleted(options: ToolExecutionCompletedOptions) {
	const { label, accepts } = executionSelector(options);
	return async ({ trace }: Pick<GradeContext, 'trace'>) =>
		await countTools(trace, label, options, accepts);
}
async function countTools(
	trace: Trace,
	label: string,
	{ input, success, times, within = 'all' }: CountedTool,
	accepts: ToolSelector['accepts'],
) {
	const selection = selectAgents(trace, within);
	if (typeof selection === 'undefined') return missing(trace);

	const tools: ToolStep[] = [];
	for (const step of trace.transcript) {
		if (step.type === 'tool' && isSelected(selection, step.agentId) && accepts(step)) {
			tools.push(step);
		}
	}

	const inputs = await Promise.all(
		tools.map(async ({ input: given }) => await issuesOf<unknown>(given, ['input'], input)),
	);
	const { max } = boundsOf(times);
	const candidates: (readonly string[])[] = [];
	for (const [index, tool] of tools.entries()) {
		const issues = inputs[index] ?? [];
		if (issues.length > 0 || typeof success === 'undefined' || tool.success === success) {
			candidates.push(issues);
			continue;
		}
		if (typeof tool.success === 'undefined' && Number.isFinite(max)) {
			return { score: 0, rationale: `Unknown completion status for ${label}.` };
		}
		candidates.push(['No matching completion status.']);
	}
	return countObserved(trace, within, label, candidates, times);
}

function countObserved(
	trace: Trace,
	within: AgentSelector,
	label: string,
	candidates: number | readonly (readonly string[])[],
	times?: Times,
) {
	const bounds = boundsOf(times);
	if (Number.isFinite(bounds.max) && hasGap(trace, within)) return missing(trace);
	return typeof candidates === 'number'
		? {
				score: Number(withinBounds(candidates, bounds)),
				rationale: `${label} must match ${describeBounds(bounds)} times. Observed ${candidates}.`,
			}
		: grade(label, bounds, candidates);
}

/** Scores the number of candidates without issues against `times`; names the closest miss when too few match. */
function grade(subject: string, bounds: Bounds, candidates: readonly (readonly string[])[]) {
	const misses = candidates.reduce<Miss[]>((found, issues, index) => {
		if (issues.length > 0) found.push({ issues, index });
		return found;
	}, []);

	const matched = candidates.length - misses.length;
	const expectation = `${subject} must match ${describeBounds(bounds)} times; ${matched} of ${candidates.length} matched.`;
	const closest = least(misses, ({ issues }) => issues.length);
	const explain = matched < bounds.min && typeof closest !== 'undefined';

	return {
		score: Number(withinBounds(matched, bounds)),
		rationale: explain
			? `${expectation} Closest is #${closest.index + 1}: ${closest.issues.join('; ')}.`
			: expectation,
	};
}

export interface ToolExecutionsCompletedInOrderOptions {
	readonly steps: readonly ExecutionStep[];
	readonly within?: AgentSelector;
}

/**
 * Scores 1 when the completed operations match `steps` in order. The agent must have had the result of a
 * step before the next one started.
 */
export function toolExecutionsCompletedInOrder({
	steps,
	within = 'all',
}: ToolExecutionsCompletedInOrderOptions) {
	return async ({ runtime, trace }: Pick<GradeContext, 'runtime' | 'trace'>) =>
		await gradeWithin(
			trace,
			within,
			async transcript =>
				await gradeTools(trace, runtime, steps, async step => {
					const { label, accepts } = executionSelector(step);
					return {
						names: [label],
						matches: await matchingTools(transcript, accepts, step),
					};
				}),
		);
}

/** `all` relates the steps of every agent. Any other selection must satisfy the check in one agent. */
async function gradeWithin(
	trace: Trace,
	within: AgentSelector,
	evaluate: (transcript: readonly Step[]) => Promise<Score>,
) {
	const selection = selectAgents(trace, within);
	if (typeof selection === 'undefined') return missing(trace);
	if (selection === 'all') {
		return hasGap(trace, selection) ? missing(trace) : await evaluate(trace.transcript);
	}

	const results = await Promise.all(
		trace.agents
			.values()
			.filter(({ id }) => selection.has(id))
			.map(async ({ id, transcript }) =>
				hasGap(trace, { agentId: id }) ? missing(trace) : await evaluate(transcript),
			),
	);
	return greatest(results, ({ score }) => score) ?? missing(trace);
}

async function gradeTools<Target>(
	{ before }: Trace,
	runtime: Runtime,
	steps: readonly Target[],
	resolve: (step: Target) => Promise<OrderedStep<ToolStep>>,
) {
	const ordered = await Promise.all(steps.map(async step => await resolve(step)));
	return gradeOrder(ordered, runtime, {
		before,
		place: ({ order }) => `#${order.start}`,
	});
}

function executionSelector(target: ExecutionStep): ToolSelector {
	if (!('action' in target)) {
		const { label, accepts } = toolSelector(target);
		return { label, accepts: step => step.completed === true && accepts(step) };
	}

	const { action, path } = target;
	return typeof path === 'undefined'
		? {
				label: action,
				accepts: ({ completed, reads }) => completed === true && Array.isArray(reads),
			}
		: {
				label: `${action} ${path}`,
				accepts: ({ completed, reads }) =>
					completed === true && reads?.includes(path) === true,
			};
}

function toolSelector({ server, tool }: ToolTarget) {
	const selector: ToolSelector =
		typeof server === 'string'
			? { label: `${server}.${tool}`, accepts: step => isTool(step, server, tool) }
			: { label: tool, accepts: ({ name }) => name === tool };
	return selector;
}

interface ToolExpectation extends ToolFilter, Pick<RuntimeTool, 'input'> {}
interface CountedTool extends ToolCount, Pick<RuntimeTool, 'input'> {}

/** The accepted tool steps with the expected input and status. */
async function matchingTools(
	transcript: Iterable<Step>,
	accepts: ToolSelector['accepts'],
	{ input, success }: ToolExpectation,
) {
	const tools: ToolStep[] = [];
	for (const step of transcript) {
		if (
			step.type === 'tool' &&
			accepts(step) &&
			(typeof success === 'undefined' || step.success === success)
		) {
			tools.push(step);
		}
	}

	if (typeof input === 'undefined') return tools;

	const issues = await Promise.all(
		tools.map(async ({ input: given }) => await match(given, input, ['input'])),
	);
	return tools.filter((_, index) => issues[index]?.length === 0);
}

/** The label of a tool and whether a step of the transcript uses it. */
interface ToolSelector {
	readonly label: string;
	readonly accepts: (step: ToolStep) => boolean;
}

export interface ServerReceivedToolCallsInOrderOptions {
	readonly steps: readonly ServerStep[];
	readonly order?: 'dispatch' | 'return-before-dispatch';
}

/**
 * Compares the acceptance at the Fake Servers across all agents. The servers really get one call after
 * the other. This tells nothing about what an agent knew.
 */
export function serverReceivedToolCallsInOrder({
	steps,
	order = 'dispatch',
}: ServerReceivedToolCallsInOrderOptions) {
	return async ({ runtime, trace }: Pick<GradeContext, 'runtime' | 'trace'>) => {
		const ordered = await Promise.all(
			steps.map(async ({ server, tool, input }) => {
				const calls = serverCalls(trace, server, tool);
				const issues = await Promise.all(
					calls.map(
						async ({ input: given }) =>
							await issuesOf<unknown>(given, ['input'], input),
					),
				);
				return {
					names: [`${server}.${tool}`],
					matches: calls.filter((_, index) => issues[index]?.length === 0),
				};
			}),
		);

		return gradeOrder<ServerCall>(ordered, runtime, {
			before:
				order === 'dispatch'
					? ({ dispatch: a }, { dispatch: b }) => a < b
					: ({ returned }, { dispatch }) => returned < dispatch,
			place: ({ dispatch }) => `#${dispatch}`,
		});
	};
}

function serverCalls({ transcript }: Pick<Trace, 'transcript'>, server: string, tool: string) {
	const calls: ServerCall[] = [];
	for (const step of transcript) {
		if (
			step.type === 'tool' &&
			typeof step.call !== 'undefined' &&
			isTool(step, server, tool)
		) {
			calls.push(step.call);
		}
	}
	return calls.sort(({ dispatch: a }, { dispatch: b }) => a - b);
}

function isTool({ mcp }: ToolStep, server: string, tool: string) {
	return mcp?.server === server && mcp.tool === tool;
}

/** An absent expectation matches every value. */
async function issuesOf<T>(given: T, path: Path, expected?: Expected<NoInfer<T>>) {
	return typeof expected === 'undefined' ? [] : await match(given, expected, path);
}

/** A candidate with issues by its index among the candidates. */
interface Miss {
	readonly issues: readonly string[];
	readonly index: number;
}
