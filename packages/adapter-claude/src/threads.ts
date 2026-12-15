import type { Invoked } from '@ascendo/core/adapter';

/** Fields shared by SDK messages and the stored log. */
interface Origin {
	readonly type: string;
	readonly task_type?: string | null | undefined;
	readonly task_id?: string | null | undefined;
	readonly tool_use_id?: string | null | undefined;
	readonly parent_tool_use_id?: string | null | undefined;
	readonly agent_id?: string | null | undefined;
}

/** A task can start after its first message reaches the SDK. Its ID survives a resume. */
export function agentsByDispatch(messages: Iterable<Origin>) {
	const agents = new Map<string, string>();
	for (const message of messages) {
		if (
			message.type === 'system' &&
			message.task_type === 'local_agent' &&
			typeof message.task_id === 'string' &&
			typeof message.tool_use_id === 'string'
		) {
			agents.set(message.tool_use_id, message.task_id);
		}
		if (
			typeof message.agent_id === 'string' &&
			typeof message.parent_tool_use_id === 'string'
		) {
			agents.set(message.parent_tool_use_id, message.agent_id);
		}
	}

	return agents;
}

/** Keep an unattributed child separate from the main thread. */
export function threadOf(
	{ agent_id: id, parent_tool_use_id: parent }: Origin,
	agents: ReadonlyMap<string, string>,
	main: string | undefined,
) {
	if (typeof id === 'string') return id;
	return typeof parent === 'string' ? agents.get(parent) : main;
}

/** Task is an alias for Agent. A resume can omit the agent name. */
export function nameCallByTool(tool: string, input: unknown) {
	if (typeof input !== 'object' || input === null) return;

	switch (tool) {
		case 'Skill':
			if ('skill' in input && typeof input.skill === 'string') {
				return { kind: 'skill', name: input.skill } satisfies Invoked;
			}
			break;
		case 'Agent':
		case 'Task':
			if ('subagent_type' in input && typeof input.subagent_type === 'string') {
				return { kind: 'agent', name: input.subagent_type } satisfies Invoked;
			}
			break;
		default:
			break;
	}
}
