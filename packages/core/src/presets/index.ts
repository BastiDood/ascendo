import { greatest, least } from 'd3-array';
import type { JsonValue, ValueOf } from 'type-fest';

import type { GradeContext, ServerCalls, WorkspaceChange } from '#contract/grade.ts';
import type { Runtime } from '#contract/runtimes.ts';
import type { Servers } from '#contract/servers.ts';
import type { Dispatch, Trace, ToolActivity, EvidenceGap } from '#contract/trace.ts';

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
import { gradeOrder, type Match } from './order.ts';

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

type CallOf<
	Server extends keyof Servers,
	Tool extends keyof Servers[Server]['tools'],
> = ServerCalls<Server>[Tool][number];

export interface ToolCalledOptions<
	Server extends keyof Servers,
	Tool extends keyof Servers[Server]['tools'] & string,
> {
	readonly server: Server;
	readonly tool: Tool;
	readonly input?: Expected<CallOf<Server, Tool>['input']>;
	readonly result?: Expected<CallOf<Server, Tool>['result']>;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/** Scores 1 when the number of matching calls of a fake tool satisfies `times`. */
export function toolCalled<
	Server extends keyof Servers,
	Tool extends keyof Servers[Server]['tools'] & string,
>({ server, tool, input, result, times }: ToolCalledOptions<Server, Tool>) {
	return async ({ trace: { calls } }: GradeContext) => {
		const candidates = await Promise.all(
			calls[server][tool].map(async ({ input: given, result: returned }) => {
				const issues = await Promise.all([
					issuesOf(given, input, ['input']),
					issuesOf(returned, result, ['result']),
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

export type ThreadSelector = 'all' | 'main' | ById | ByAgent;

export interface AgentUsedOptions {
	readonly agent: string;
	readonly times?: Times;
	readonly within?: ThreadSelector;
}

/** Counts distinct delegated threads. Resuming a thread does not spawn another one. */
export function agentUsed({ agent, times, within = 'all' }: AgentUsedOptions) {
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
			.filter(thread => thread.agent === agent && includes(thread.parentId));

		return countObserved(
			trace,
			within,
			`Agent \`${agent}\``,
			times,
			agents.reduce(count => count + 1, 0),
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
			rationale: `${path} was ${change?.status ?? 'unchanged'}.`,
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

		return countObserved(trace, within, `Skill \`${label}\``, times, runs);
	};
}

export interface ToolUsedOptions {
	readonly within?: ThreadSelector;
	readonly success?: boolean;
	/** Name of a harness tool, such as `Bash`. */
	readonly tool: string;
	readonly input?: Expected<JsonValue>;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/** Scores 1 when the number of matching uses of a harness tool satisfies `times`. */
export function toolUsed({ tool, input, times, within = 'all', success }: ToolUsedOptions) {
	return async ({ trace }: Pick<GradeContext, 'trace'>) => {
		const includes = selected(trace, within);
		if (typeof includes === 'undefined') return missing(trace);

		const uses = trace.toolUses
			.values()
			.filter(({ request }) => request.name === tool && includes(request.threadId));

		const candidates = await Promise.all(
			uses.map(async ({ request, completions }) => {
				const issues = await issuesOf(request.input, input, ['input']);
				if (issues.length > 0 || typeof success === 'undefined') return issues;
				const known = new Set(
					completions
						.values()
						.map(({ success: status }) => status)
						.filter(status => typeof status !== 'undefined'),
				);
				if (known.size !== 1) return;
				return known.has(success) ? [] : ['No matching completion status.'];
			}),
		);

		const { max } = boundsOf(times);
		return Number.isFinite(max) && candidates.some(issues => typeof issues === 'undefined')
			? { score: 0, rationale: `Unknown completion status for ${tool}.` }
			: countObserved(
					trace,
					within,
					`\`${tool}\``,
					times,
					candidates.map(issues => issues ?? ['Unknown completion status.']),
				);
	};
}

function countObserved(
	trace: Trace,
	within: ThreadSelector,
	label: string,
	times: Times | undefined,
	candidates: number | readonly (readonly string[])[],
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

/** A call of a fake tool as one step of `toolsUsedInOrder`. */
interface ServerStepOf<
	Server extends keyof Servers,
	Tool extends keyof Servers[Server]['tools'] & string,
> {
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
				readonly [Tool in keyof Servers[Server]['tools'] & string]: ServerStepOf<
					Server,
					Tool
				>;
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

export type OrderStep = ServerStep | RuntimeStep | RuntimeTool;

export interface ToolsUsedInOrderOptions {
	readonly steps: readonly OrderStep[];
	readonly within?: ThreadSelector;
	/** Require evidence of a successful completion before the next request. */
	readonly order?: 'request' | 'completion-before-request';
}

/** An Agent selector must satisfy the entire sequence in one instance. */
export function toolsUsedInOrder({
	steps,
	within = 'all',
	order = 'request',
}: ToolsUsedInOrderOptions) {
	return async ({ runtime, trace }: Pick<GradeContext, 'runtime' | 'trace'>) => {
		const includes = selected(trace, within);
		if (typeof includes === 'undefined' || (within === 'all' && hasGap(trace, within))) {
			return missing(trace);
		}

		if (within === 'all') {
			return await gradeUses(trace, runtime, steps, order, trace.toolUses);
		}

		const selectedUses = trace.toolUses
			.values()
			.filter(({ request }) => includes(request.threadId));

		const groups = Map.groupBy(selectedUses, ({ request }) => request.threadId);
		const results = await Promise.all(
			groups
				.entries()
				.map(async ([threadId, uses]) =>
					typeof threadId === 'string' && hasGap(trace, { threadId })
						? missing(trace)
						: await gradeUses(trace, runtime, steps, order, uses),
				),
		);

		return (
			greatest(results, ({ score }) => score) ?? {
				score: 0,
				rationale: 'No requests in the selected threads.',
			}
		);
	};
}

async function gradeUses(
	trace: Trace,
	runtime: Runtime,
	steps: readonly OrderStep[],
	order: NonNullable<ToolsUsedInOrderOptions['order']>,
	uses: Trace['toolUses'] | readonly ToolActivity[],
) {
	const ordered = await Promise.all(
		steps.map(async step => await orderedStep(step, runtime, uses.values())),
	);

	if (steps.length > 1) {
		const sources = new Set<string | null>();
		for (const { matches } of ordered) {
			if (typeof matches === 'undefined') continue;

			for (const { value } of matches) {
				const { source } = value.request.position;
				sources.add(source.kind === 'log' ? null : source.id);
				if (sources.size > 1) {
					return {
						score: 0,
						rationale: 'Order is unknown across independent native histories.',
					};
				}
			}
		}
	}

	return gradeOrder(ordered, runtime, ({ request, completions }, { request: next }) => {
		if (order === 'request') return;

		if (
			completions.some(item => item.success === false) ||
			!completions.some(
				item => item.success === true && trace.compare(item, next) === 'before',
			)
		) {
			return `No successful completion of ${request.name} established before ${next.name}.`;
		}
	});
}

function selected({ threads, agents, main }: Trace, within: ThreadSelector) {
	if (threads.size === 0) return;
	if (within === 'all') return () => true;

	if (within === 'main' || !('agent' in within)) {
		const id = within === 'main' ? main : within.threadId;
		if (typeof id === 'undefined' || !threads.has(id)) return;
		return (candidate?: string) => candidate === id;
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
			return `No thread ID for dispatch ${gap.toolUseId}.`;
		case 'missing-transcript':
			return `Missing transcript for ${gap.threadId}.`;
		case 'unknown-history-boundary':
			return `No inherited boundary for ${gap.threadId}.`;
		case 'unlinked-transcript':
			return `No stream identity for transcript ${gap.threadId}.`;
	}
}

async function orderedStep(step: OrderStep, runtime: Runtime, uses: Iterable<ToolActivity>) {
	if (typeof step.server !== 'undefined') {
		const { server, tool, input } = step;
		return {
			names: [`${server}.${tool}`],
			matches: await matching(
				uses,
				({ mcp }) => mcp?.server === server && mcp.tool === tool,
				input,
			),
		};
	}

	let entry: string | RuntimeTool;
	if (typeof step.tool === 'string') {
		entry = step;
	} else {
		const mapped = step[runtime];
		if (typeof mapped === 'undefined') return { names: namedTools(step) };
		entry = mapped;
	}

	const { tool, input }: RuntimeTool = typeof entry === 'string' ? { tool: entry } : entry;
	return {
		names: [tool],
		matches: await matching(uses, ({ request }) => request.name === tool, input),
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

export interface ToolsCalledInOrderOptions {
	readonly steps: readonly ServerStep[];
	readonly order?: 'dispatch' | 'return-before-dispatch';
}

/** Compares acceptance at the Fake Servers across the entire Session. */
export function toolsCalledInOrder({ steps, order = 'dispatch' }: ToolsCalledInOrderOptions) {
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

async function matching<T extends ToolActivity | Dispatch>(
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
			const { input } = 'request' in value ? value.request : value;
			const issues = await match(input, expected, ['input']);
			if (issues.length === 0) return candidate;
		}),
	);

	return matches.filter(candidate => typeof candidate !== 'undefined');
}

/** An absent expectation matches every value. */
async function issuesOf<T>(given: T, expected: Expected<NoInfer<T>> | undefined, path: Path) {
	return typeof expected === 'undefined' ? [] : await match(given, expected, path);
}

/** A candidate with issues by its index among the candidates. */
interface Miss {
	readonly issues: readonly string[];
	readonly index: number;
}
