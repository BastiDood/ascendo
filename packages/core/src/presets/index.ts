import type { JsonValue } from 'type-fest';

import type { GradeContext, ServerCalls } from '#contract/grade.ts';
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

export type { Expected, Predicate, Range, Times } from './match.ts';

export interface ReplyMatchesOptions {
	readonly pattern: RegExp;
}

/** Scores 1 when the final reply matches the pattern. */
export function replyMatches({ pattern }: ReplyMatchesOptions) {
	return ({ transcript: { reply } }: GradeContext) => ({
		// `test` would advance `lastIndex` of a global or sticky pattern across runs.
		score: Number(reply.search(pattern) !== -1),
		rationale: `The reply must match ${pattern.source}.`,
	});
}

type CallOf<
	Server extends keyof Servers,
	Tool extends keyof Servers[Server]['tools'],
> = ServerCalls<Server>[Tool][number];

export interface CalledOptions<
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
export function called<
	Server extends keyof Servers,
	Tool extends keyof Servers[Server]['tools'] & string,
>({ server, tool, input, result, times }: CalledOptions<Server, Tool>) {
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

		return grade(`${String(server)}.${tool}`, boundsOf(times), candidates);
	};
}

export interface SkillUsedOptions {
	/** The plugin of the skill; absent for a skill that belongs to no plugin. */
	readonly plugin?: string;
	readonly skill: string;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/**
 * Scores 1 when the number of runs of `skill` satisfies `times`. A run is any run of the skill that
 * the harness reports, on any thread, subagents included.
 */
export function skillUsed({ plugin, skill, times }: SkillUsedOptions) {
	const label = typeof plugin === 'undefined' ? skill : `${plugin}:${skill}`;
	return ({ transcript: { skills } }: GradeContext) => {
		const runs = skills.flatMap(run =>
			run.plugin === plugin && run.name === skill ? [[]] : [],
		);
		return grade(`Skill ${label}`, boundsOf(times), runs);
	};
}

export interface UsedOptions {
	/** Name of a harness tool, such as `Bash`. */
	readonly tool: string;
	readonly input?: Expected<JsonValue>;
	/** Defaults to at least once. */
	readonly times?: Times;
}

/** Scores 1 when the number of matching uses of a harness tool satisfies `times`. */
export function used({ tool, input, times }: UsedOptions) {
	return async ({ transcript: { toolUses } }: GradeContext) => {
		const candidates = await Promise.all(
			toolUses.flatMap(({ name, input: given }) =>
				name === tool ? [issuesOf(given, input, ['input'])] : [],
			),
		);

		return grade(tool, boundsOf(times), candidates);
	};
}

/** An absent expectation matches every value. */
async function issuesOf<T>(given: T, expected: Expected<NoInfer<T>> | undefined, path: Path) {
	return typeof expected === 'undefined' ? [] : await match(given, expected, path);
}

/** Scores the number of candidates without issues against `times`; names the closest miss when too few match. */
function grade(subject: string, bounds: Bounds, candidates: readonly (readonly string[])[]) {
	const misses = candidates.flatMap((issues, index) =>
		issues.length === 0 ? [] : [{ issues, index }],
	);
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
