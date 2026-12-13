import type { JsonValue, ValueOf } from 'type-fest';

import type { GradeContext, ServerCalls, ToolUse } from '#contract/grade.ts';
import type { Runtime } from '#contract/runtimes.ts';
import type { Servers } from '#contract/servers.ts';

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
import { gradeOrder } from './order.ts';

export type { Expected, Predicate, Range, Times } from './match.ts';

export interface ReplyMatchesOptions {
	readonly pattern: RegExp;
}

/** Scores 1 when the final reply matches the pattern. */
export function replyMatches({ pattern }: ReplyMatchesOptions) {
	return ({ transcript: { reply } }: GradeContext) => ({
		// `test` would advance `lastIndex` of a global or sticky pattern across runs.
		score: Number(reply.search(pattern) !== -1),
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
	return async ({ transcript: { calls } }: GradeContext) => {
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

export interface SkillUsedOptions {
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
export function skillUsed({ plugin, skill, times }: SkillUsedOptions) {
	const label = typeof plugin === 'undefined' ? skill : `${plugin}:${skill}`;
	return ({ transcript: { skills } }: GradeContext) => {
		const runs = skills.reduce<string[][]>((matched, run) => {
			if (run.plugin === plugin && run.name === skill) matched.push([]);
			return matched;
		}, []);
		return grade(`Skill \`${label}\``, boundsOf(times), runs);
	};
}

export interface ToolUsedOptions {
	/** Name of a harness tool, such as `Bash`. */
	readonly tool: string;
	readonly input?: Expected<JsonValue>;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/** Scores 1 when the number of matching uses of a harness tool satisfies `times`. */
export function toolUsed({ tool, input, times }: ToolUsedOptions) {
	return async ({ transcript: { toolUses } }: GradeContext) => {
		const candidates = await Promise.all(
			toolUses.reduce<Promise<readonly string[]>[]>((pending, { name, input: given }) => {
				if (name === tool) pending.push(issuesOf(given, input, ['input']));
				return pending;
			}, []),
		);

		return grade(`\`${tool}\``, boundsOf(times), candidates);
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
	readonly tool: string;
	readonly input?: Expected<JsonValue>;
}

/**
 * A step that uses a built-in tool. Each key names the tool for one Runtime. An example is
 * `{ claude: 'Edit', codex: 'apply_patch' }`. A Runtime without a key skips the step.
 */
export interface RuntimeStep extends Readonly<Partial<Record<Runtime, string | RuntimeTool>>> {
	readonly server?: never;
}

export type OrderStep = ServerStep | RuntimeStep;

export interface ToolsUsedInOrderOptions {
	readonly steps: readonly OrderStep[];
}

/**
 * Scores 1 when the tool uses of the main thread follow the order of `steps`. Each step matches the
 * first use after the use of the step before it. Other uses may come in between. A use of a step
 * before the use of the step before it fails the order. A use that also matches an earlier step is
 * exempt. The rationale counts the tool uses from #1.
 *
 * The order is the order of the transcript. Calls that ran in parallel can appear in either order.
 * The calls of a subagent do not appear.
 */
export function toolsUsedInOrder({ steps }: ToolsUsedInOrderOptions) {
	return async ({ runtime, transcript: { toolUses } }: GradeContext) => {
		const ordered = await Promise.all(
			steps.map(async step => await orderedStep(step, runtime, toolUses)),
		);
		return gradeOrder(ordered, runtime);
	};
}

/** The step under the Runtime with a match for each use. A step that the Runtime has no tool for has no matches. */
async function orderedStep(step: OrderStep, runtime: Runtime, uses: readonly ToolUse[]) {
	if (typeof step.server !== 'undefined') {
		const { server, tool, input } = step;
		// Both adapters name a fake tool as Claude Code does.
		return {
			names: [`${server}.${tool}`],
			matches: await matchesOf(uses, `mcp__${server}__${tool}`, input),
		};
	}
	const entry = step[runtime];
	if (typeof entry === 'undefined') return { names: namedTools(step) };
	return typeof entry === 'string'
		? { names: [entry], matches: await matchesOf(uses, entry) }
		: { names: [entry.tool], matches: await matchesOf(uses, entry.tool, entry.input) };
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

/** Whether each use names the tool and matches the input. */
async function matchesOf(uses: readonly ToolUse[], name: string, input?: Expected<JsonValue>) {
	return await Promise.all(
		uses.map(async use => {
			if (use.name !== name) return false;
			const issues = await issuesOf(use.input, input, ['input']);
			return issues.length === 0;
		}),
	);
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

/** Scores the number of candidates without issues against `times`; names the closest miss when too few match. */
function grade(subject: string, bounds: Bounds, candidates: readonly (readonly string[])[]) {
	const misses = candidates.reduce<Miss[]>((found, issues, index) => {
		if (issues.length > 0) found.push({ issues, index });
		return found;
	}, []);
	const matched = candidates.length - misses.length;

	const expectation = `${subject} must match ${describeBounds(bounds)} times; ${matched} of ${candidates.length} matched.`;
	const [closest] = misses.toSorted(({ issues: a }, { issues: b }) => a.length - b.length);
	const explain = matched < bounds.min && typeof closest !== 'undefined';

	return {
		score: Number(withinBounds(matched, bounds)),
		rationale: explain
			? `${expectation} Closest is #${closest.index + 1}: ${closest.issues.join('; ')}.`
			: expectation,
	};
}
