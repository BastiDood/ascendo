import type { GradeContext, Servers } from './index.ts';

export interface ReplyMatchesOptions {
	readonly pattern: RegExp;
}

/** Scores 1 when the final reply matches the pattern. */
export function replyMatches({ pattern }: ReplyMatchesOptions) {
	return ({ transcript: { reply } }: GradeContext) => ({
		score: Number(pattern.test(reply)),
		rationale: `The reply must match ${pattern.source}.`,
	});
}

export interface ToolCountOptions {
	/** Name of a harness tool, such as `Bash`. */
	readonly name: string;
	readonly count: number;
}

/** Scores 1 when the agent used a harness tool exactly `count` times. */
export function toolCount({ name, count }: ToolCountOptions) {
	return ({ transcript: { toolUses } }: GradeContext) => {
		const { length } = toolUses.filter(use => use.name === name);
		return {
			score: Number(length === count),
			rationale: `${name}: ${length} uses, expected ${count}.`,
		};
	};
}

export interface CallCountOptions<Server extends keyof Servers> {
	readonly server: Server;
	readonly tool: keyof Servers[Server]['tools'] & string;
	readonly count: number;
}

/** Scores 1 when the agent called a fake tool exactly `count` times. */
export function callCount<Server extends keyof Servers>({
	server,
	tool,
	count,
}: CallCountOptions<Server>) {
	return ({ transcript: { calls } }: GradeContext) => {
		const { length } = calls[server][tool];
		return {
			score: Number(length === count),
			rationale: `${String(server)}.${tool}: ${length} calls, expected ${count}.`,
		};
	};
}
