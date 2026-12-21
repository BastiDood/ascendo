import { greatest, least } from 'd3-array';
import type { JsonValue, ValueOf } from 'type-fest';

import type { GradeContext, Score, WorkspaceChange } from '#contract/grade.ts';
import type { Runtime } from '#contract/runtimes.ts';
import type { Servers } from '#contract/servers.ts';
import type {
	Dispatch,
	ServerCalls,
	Trace,
	ToolActivity,
	ToolExecution,
	EvidenceGap,
} from '#contract/trace.ts';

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
import { gradeOrder, type Match, type OrderedStep } from './order.ts';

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
> = ServerCalls<Server>[Tool][number];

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
	return async ({ trace: { calls } }: GradeContext) => {
		const candidates = await Promise.all(
			calls[server][tool].map(async ({ input: given, result: returned }) => {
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

interface ById {
	readonly threadId: string;
}

interface ByAgent {
	readonly agent: string;
}

interface Delegated {
	/** Any subagent at any depth. An ordered check stays in one thread. */
	readonly delegated: true;
}

export type ThreadSelector = 'all' | 'main' | ById | ByAgent | Delegated;

export interface AgentUsedOptions {
	/** Omit to count every delegated thread, including those without a reported name. */
	readonly agent?: string;
	readonly times?: Times;
	/** Select the parent threads whose direct children count. */
	readonly within?: ThreadSelector;
}

/** Counts distinct delegated threads. Resuming a thread does not spawn another one. */
export function agentUsed({ agent, times, within = 'all' }: AgentUsedOptions = {}) {
	return ({ trace }: Pick<GradeContext, 'trace'>) => {
		const includes = selected(trace, within);
		if (typeof includes === 'undefined') return missing(trace);

		const { max } = boundsOf(times);
		if (
			Number.isFinite(max) &&
			trace.gaps.some(gap => {
				if (!('threadId' in gap)) return gap.kind === 'unknown-thread';

				const child = trace.agents.get(gap.threadId);
				return (
					typeof child?.agent === 'undefined' &&
					(typeof child?.parentId === 'undefined' || includes(child.parentId))
				);
			})
		) {
			return missing(trace);
		}

		const agents = trace.agents
			.values()
			.filter(
				thread =>
					(typeof agent === 'undefined' || thread.agent === agent) &&
					includes(thread.parentId),
			);

		return countObserved(
			trace,
			within,
			typeof agent === 'undefined' ? 'Delegated thread' : `Agent \`${agent}\``,
			agents.reduce(count => count + 1, 0),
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
	readonly within?: ThreadSelector;
	/** The plugin under test of the skill. Without it, `skill` is the whole name that the harness wrote for any other skill. */
	readonly plugin?: string;
	readonly skill: string;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/**
 * Scores 1 when the number of runs of `skill` satisfies `times`. A run is any run of the skill that
 * the harness reports on any thread, subagents included.
 */
export function skillUsed({ plugin, skill, times, within = 'all' }: SkillUsedOptions) {
	const label = typeof plugin === 'undefined' ? skill : `${plugin}:${skill}`;
	return ({ trace }: Pick<GradeContext, 'trace'>) => {
		const includes = selected(trace, within);
		if (typeof includes === 'undefined') return missing(trace);

		const runs = trace.skills.reduce(
			(matched, run) =>
				run.plugin === plugin && run.name === skill && includes(run.threadId)
					? matched + 1
					: matched,
			0,
		);

		return countObserved(trace, within, `Skill \`${label}\``, runs, times);
	};
}

type ToolTarget = RuntimeTool | ServerStep;
export type AgentRequestedToolOptions = CountOptions<ToolTarget>;

/** Scores 1 when the number of matching requests for a harness tool satisfies `times`. */
export function agentRequestedTool(options: AgentRequestedToolOptions) {
	const { input, times, within = 'all', success } = options;
	const { label, accepts } = new ToolSelector(options);

	return async ({ trace }: Pick<GradeContext, 'trace'>) => {
		const includes = selected(trace, within);
		if (typeof includes === 'undefined') return missing(trace);

		const uses = trace.toolUses
			.values()
			.filter(use => includes(use.request.threadId) && accepts(use));

		const candidates = await Promise.all(
			uses.map(async ({ request, completions }) => {
				const issues = await issuesOf(request.input, ['input'], input);
				if (issues.length > 0 || typeof success === 'undefined') return issues;

				const known = new Set(
					completions
						.values()
						.map(({ success }) => success)
						.filter(status => typeof status !== 'undefined'),
				);
				if (known.size !== 1) return;
				return known.has(success) ? [] : ['No matching completion status.'];
			}),
		);

		const { max } = boundsOf(times);
		return Number.isFinite(max) && candidates.some(issues => typeof issues === 'undefined')
			? { score: 0, rationale: `Unknown completion status for ${label}.` }
			: countObserved(
					trace,
					within,
					`\`${label}\``,
					candidates.map(issues => issues ?? ['Unknown completion status.']),
					times,
				);
	};
}

/** An absent expectation matches every value. */
async function issuesOf<T>(given: T, path: Path, expected?: Expected<NoInfer<T>>) {
	return typeof expected === 'undefined' ? [] : await match(given, expected, path);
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

export type OrderStep = ToolTarget | RuntimeStep;

export interface AgentRequestedToolsInOrderOptions {
	readonly steps: readonly OrderStep[];
	readonly within?: ThreadSelector;
	/** Require evidence of a successful completion before the next request. */
	readonly order?: 'request' | 'completion-before-request';
}

/** An Agent selector must satisfy the entire sequence in one instance. */
export function agentRequestedToolsInOrder({
	steps,
	within = 'all',
	order = 'request',
}: AgentRequestedToolsInOrderOptions) {
	return async ({ runtime, trace }: Pick<GradeContext, 'runtime' | 'trace'>) =>
		await gradeWithin(
			trace,
			within,
			trace.toolUses,
			async uses => await gradeUses(trace, runtime, steps, order, uses),
		);
}

async function gradeUses(
	trace: Trace,
	runtime: Runtime,
	steps: readonly OrderStep[],
	order: NonNullable<AgentRequestedToolsInOrderOptions['order']>,
	uses: Sequence<ToolActivity>,
) {
	const ordered = await Promise.all(
		steps.map(async step => await orderedStep(step, runtime, uses.values())),
	);

	return independentSources(ordered)
		? UNKNOWN_ORDER
		: gradeOrder(ordered, runtime, ({ request, completions }, { request: next }) => {
				if (order === 'request') return;

				if (
					completions.some(item => item.success === false) ||
					!completions.some(
						item => item.success === true && trace.compare(item, next) === 'before',
					)
				) {
					return `No successful completion of \`${request.name}\` established before \`${next.name}\`.`;
				}
			});
}

async function orderedStep(step: OrderStep, runtime: Runtime, uses: Iterable<ToolActivity>) {
	let entry: string | ToolTarget;
	if (typeof step.tool === 'string') {
		entry = step;
	} else {
		const mapped = step[runtime];
		if (typeof mapped === 'undefined') return { names: namedTools(step) };
		entry = mapped;
	}

	const target = typeof entry === 'string' ? { tool: entry } : entry;
	const { label, accepts } = new ToolSelector(target);
	return {
		names: [label],
		matches: await matching(uses, accepts, target.input),
	};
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

type Sequence<T> = ReadonlyMap<string, T> | readonly T[];

const UNKNOWN_ORDER = Object.freeze({
	score: 0,
	rationale: 'Order is unknown across independent native histories.',
});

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
	readonly within?: ThreadSelector;
	readonly times?: Times;
}

type CountOptions<T> = T & ToolCount;

type ExecutionTarget<Options> = (ReadStep | ToolTarget) & Options;
export type ExecutionStep = ExecutionTarget<ToolFilter>;
export type ToolExecutionCompletedOptions = ExecutionTarget<ToolCount>;
/** Count completed operations. One command can report several actions but counts only once. */
export function toolExecutionCompleted(options: ToolExecutionCompletedOptions) {
	const { within = 'all', times, success } = options;
	return async ({ trace }: Pick<GradeContext, 'trace'>) => {
		const includes = selected(trace, within);
		if (typeof includes === 'undefined') return missing(trace);

		const items = trace.executions.values().filter(({ threadId }) => includes(threadId));
		const { label, matches } = await executionMatches(options, items);
		let count = 0;
		const { max } = boundsOf(times);
		const bounded = Number.isFinite(max);
		for (const { value } of matches) {
			if (typeof success === 'undefined' || value.success === success) {
				++count;
			} else if (bounded && typeof value.success === 'undefined') {
				return { score: 0, rationale: `Unknown completion status for ${label}.` };
			}
		}

		return countObserved(trace, within, label, count, times);
	};
}

function countObserved(
	trace: Trace,
	within: ThreadSelector,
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
	readonly within?: ThreadSelector;
	/** Strict order needs a successful result before the next start or its request. */
	readonly order?: 'completion' | 'completion-before-start';
}

/** Compare completions within one source. A strict edge needs a successful earlier result. */
export function toolExecutionsCompletedInOrder({
	steps,
	within = 'all',
	order = 'completion',
}: ToolExecutionsCompletedInOrderOptions) {
	return async ({ runtime, trace }: Pick<GradeContext, 'runtime' | 'trace'>) =>
		await gradeWithin(
			trace,
			within,
			trace.executions,
			async items => await gradeExecutions(trace, runtime, steps, order, items),
		);
}

async function gradeWithin<T extends ToolActivity | ToolExecution>(
	trace: Trace,
	within: ThreadSelector,
	items: ReadonlyMap<string, T>,
	evaluate: (group: Sequence<T>) => Promise<Score>,
) {
	const includes = selected(trace, within);
	if (typeof includes === 'undefined' || (within === 'all' && hasGap(trace, within))) {
		return missing(trace);
	}
	if (within === 'all') return await evaluate(items);

	const groups = new Map<string, T[]>();
	for (const item of items.values()) {
		const { threadId } = 'completions' in item ? item.request : item;
		if (typeof threadId === 'string' && includes(threadId)) {
			groups.getOrInsertComputed(threadId, () => []).push(item);
		}
	}

	const results = await Promise.all(
		groups
			.entries()
			.map(async ([threadId, group]) =>
				hasGap(trace, { threadId }) ? missing(trace) : await evaluate(group),
			),
	);
	return (
		greatest(results, ({ score }) => score) ?? {
			score: 0,
			rationale: 'No matching activity in the selected threads.',
		}
	);
}

function selected({ threads, agents, main }: Trace, within: ThreadSelector) {
	if (threads.size === 0) return;
	if (within === 'all') return () => true;

	if (within === 'main' || 'threadId' in within) {
		const id = within === 'main' ? main : within.threadId;
		if (typeof id === 'undefined' || !threads.has(id)) return;
		return (candidate?: string) => candidate === id;
	}

	if ('delegated' in within) {
		if (agents.size === 0) return;
		return (id?: string) => typeof id === 'string' && agents.has(id);
	}

	const ids = new Set(
		agents
			.values()
			.filter(thread => thread.agent === within.agent)
			.map(({ id }) => id),
	);
	if (ids.size === 0) return;
	return (id?: string) => typeof id === 'string' && ids.has(id);
}

function hasGap(trace: Trace, within: ThreadSelector) {
	if (within === 'all') return trace.gaps.length > 0;
	if (typeof within === 'object' && 'delegated' in within) {
		return trace.gaps.some(gap => !('threadId' in gap) || gap.threadId !== trace.main);
	}
	if (typeof within === 'object' && 'agent' in within) {
		return trace.gaps.some(gap => {
			if (!('threadId' in gap)) return true;

			const thread = trace.threads.get(gap.threadId);
			const name = thread?.agent;
			return typeof name === 'undefined' || name === within.agent;
		});
	}

	const id = within === 'main' ? trace.main : within.threadId;
	return trace.gaps.some(gap =>
		'threadId' in gap
			? gap.threadId === id
			: gap.kind === 'unknown-thread' && id !== trace.main,
	);
}

function missing({ gaps }: Trace) {
	return {
		score: 0,
		rationale:
			gaps.length > 0
				? gaps.map(gap => describeGap(gap)).join(' ')
				: 'No matching thread was observed.',
	};
}

function describeGap(gap: EvidenceGap) {
	switch (gap.kind) {
		case 'missing-main-thread':
			return 'No main thread ID.';
		case 'unknown-thread':
			return `No thread ID for dispatch \`${gap.toolUseId}\`.`;
		case 'missing-transcript':
			return `Missing transcript for \`${gap.threadId}\`.`;
		case 'unknown-history-boundary':
			return `No inherited boundary for \`${gap.threadId}\`.`;
		case 'unlinked-transcript':
			return `No stream identity for transcript \`${gap.threadId}\`.`;
	}
}

async function gradeExecutions(
	trace: Trace,
	runtime: Runtime,
	steps: readonly ExecutionStep[],
	order: NonNullable<ToolExecutionsCompletedInOrderOptions['order']>,
	items: Sequence<ToolExecution>,
) {
	const ordered = await Promise.all(
		steps.map(async step => {
			const { label, matches } = await executionMatches(step, items.values());
			return {
				names: [label],
				matches:
					typeof step.success === 'undefined'
						? matches
						: matches.filter(({ value }) => value.success === step.success),
			};
		}),
	);

	return independentSources(ordered)
		? UNKNOWN_ORDER
		: gradeOrder(ordered, runtime, (previous, next) => {
				if (order === 'completion') return;
				if (previous.success !== true || !completedBeforeStart(trace, previous, next)) {
					return `No successful completion of \`${previous.name}\` established before the start of \`${next.name}\`.`;
				}
			});
}

async function executionMatches(step: ExecutionStep, items: Iterable<ToolExecution>) {
	if (!('action' in step)) {
		const { label, accepts } = new ToolSelector(step);
		return { label, matches: await matching(items, accepts, step.input) };
	}

	return {
		label: typeof step.path === 'undefined' ? step.action : `${step.action} ${step.path}`,
		matches: await matching(
			items,
			({ actions }) =>
				actions?.some(
					({ path }) => typeof step.path === 'undefined' || path === step.path,
				) === true,
		),
	};
}

class ToolSelector {
	readonly label: string;
	readonly accepts: (value: ToolActivity | ToolExecution) => boolean;

	constructor({ server, tool }: ToolTarget) {
		if (typeof server === 'string') {
			this.label = `${server}.${tool}`;
			this.accepts = ({ mcp }) => mcp?.server === server && mcp.tool === tool;
		} else {
			this.label = tool;
			this.accepts = value =>
				('completions' in value ? value.request.name : value.name) === tool;
		}
	}
}

function independentSources(steps: readonly OrderedStep<ToolActivity | ToolExecution>[]) {
	if (steps.length < 2) return false;

	const sources = new Set<string | null>();
	for (const { matches } of steps) {
		if (typeof matches === 'undefined') continue;

		for (const { value } of matches) {
			const { source } = 'completions' in value ? value.request.position : value.position;
			sources.add(source.kind === 'log' ? null : source.id);
			if (sources.size > 1) return true;
		}
	}

	return false;
}

function completedBeforeStart(trace: Trace, previous: ToolExecution, next: ToolExecution) {
	return typeof previous.completedAtMs === 'number' && typeof next.startedAtMs === 'number'
		? trace.compare(previous, next) === 'before' && previous.completedAtMs < next.startedAtMs
		: typeof next.request !== 'undefined' && trace.compare(previous, next.request) === 'before';
}

export interface ServerReceivedToolCallsInOrderOptions {
	readonly steps: readonly ServerStep[];
	readonly order?: 'dispatch' | 'return-before-dispatch';
}

/** Compares acceptance at the Fake Servers across the entire Session. */
export function serverReceivedToolCallsInOrder({
	steps,
	order = 'dispatch',
}: ServerReceivedToolCallsInOrderOptions) {
	return async ({ runtime, trace: { dispatches } }: Pick<GradeContext, 'runtime' | 'trace'>) => {
		const ordered = await Promise.all(
			steps.map(async ({ server, tool, input }) => ({
				names: [`${server}.${tool}`],
				matches: await matching(
					dispatches,
					call => call.server === server && call.tool === tool,
					input,
				),
			})),
		);

		return gradeOrder(ordered, runtime, ({ returned }, { dispatch }) => {
			if (order === 'return-before-dispatch' && returned >= dispatch) {
				return 'The calls overlapped.';
			}
		});
	};
}

async function matching<T extends ToolActivity | ToolExecution | Dispatch>(
	values: Iterable<T>,
	accepts: (value: T) => boolean,
	expected?: Expected<JsonValue>,
) {
	const candidates: Match<T>[] = [];
	let index = 0;
	for (const value of values) {
		if (accepts(value)) candidates.push({ index, value });
		++index;
	}

	if (typeof expected === 'undefined') return candidates;

	const matches = await Promise.all(
		candidates.map(async candidate => {
			const { value } = candidate;
			const { input } = 'completions' in value ? value.request : value;
			if (typeof input === 'undefined') return;

			const issues = await match(input, expected, ['input']);
			if (issues.length === 0) return candidate;
		}),
	);

	return matches.filter(candidate => typeof candidate !== 'undefined');
}

/** A candidate with issues by its index among the candidates. */
interface Miss {
	readonly issues: readonly string[];
	readonly index: number;
}
