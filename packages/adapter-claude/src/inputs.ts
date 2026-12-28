import type { Invoked } from '@ascendo/core/harness';
import { z } from 'zod';

const SkillName = z.object({ skill: z.string() }).transform(({ skill }) => skill);
const AgentName = z
	.object({ subagent_type: z.string().optional() })
	.transform(({ subagent_type }) => subagent_type);
const ReadPath = z.object({ file_path: z.string().min(1) }).transform(({ file_path }) => file_path);

export function readPathOf(tool: string, input: unknown) {
	if (tool !== 'Read') return;
	return inputField(ReadPath, input);
}

/** A resume can omit the agent name. */
export function nameCallByTool(tool: string, input: unknown) {
	switch (canonicalToolName(tool)) {
		case 'Skill': {
			const name = inputField(SkillName, input);
			if (typeof name === 'string') return { kind: 'skill', name } satisfies Invoked;
			break;
		}
		case 'Agent': {
			const name = inputField(AgentName, input);
			if (typeof name === 'string') return { kind: 'agent', name } satisfies Invoked;
			break;
		}
		default:
			break;
	}
}

/** Claude Code still lists `Task` in `system:init`. Older calls also use that name. */
export function canonicalToolName(name: string) {
	return name === 'Task' ? 'Agent' : name;
}

/** An unrecognized input still belongs to the request. Only the derived field is absent. */
function inputField(schema: z.ZodType<string | undefined>, input: unknown) {
	try {
		return schema.parse(input);
	} catch (error) {
		if (error instanceof z.ZodError) return;
		throw error;
	}
}
