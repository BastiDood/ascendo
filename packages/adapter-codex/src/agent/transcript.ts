import type { Message, ToolResultPart } from '@ascendo/core';
import type { McpToolCallItem, ThreadItem } from '@openai/codex-sdk';
import type { JsonValue, Writable } from 'type-fest';
import { z } from 'zod';

const Json = z.json();

/** The SDK passes through the action and results of codex exec without typing them. */
const WebSearch = z.object({
	query: z.string(),
	action: Json.exactOptional(),
	results: z.array(Json).exactOptional(),
});
type WebSearch = z.infer<typeof WebSearch>;

/**
 * The main conversation for the Judge. Each operation comes from a completed SDK item.
 * Only the native rollout can establish the position of its request.
 */
export function normalizeItems(prompt: string, items: readonly ThreadItem[]) {
	return [
		{ role: 'user', parts: [{ type: 'text', text: prompt }] } satisfies Message,
		...items.flatMap(item => toMessages(item)),
	];
}

function toMessages(item: ThreadItem): Message[] {
	switch (item.type) {
		case 'agent_message': {
			const message: Writable<Message> = {
				role: 'assistant',
				parts: [{ type: 'text', text: item.text }],
			};
			if (typeof item.phase === 'string') message.phase = item.phase;
			return [message];
		}
		case 'reasoning':
			return [{ role: 'assistant', parts: [{ type: 'thinking', text: item.text }] }];
		case 'command_execution': {
			const { id, command, aggregated_output: output, exit_code: code, status } = item;
			const failed = status !== 'completed' || code !== 0;
			return toolCall(
				id,
				'shell',
				{ command },
				{ type: failed ? 'error' : 'success', text: output },
			);
		}
		case 'file_change': {
			const { id, changes, status } = item;
			const input = { changes: changes.map(({ path, kind }) => ({ path, kind })) };
			return toolCall(id, 'apply_patch', input, {
				type: status === 'completed' ? 'success' : 'error',
				text: status,
			});
		}
		case 'mcp_tool_call':
			return toolCall(
				item.id,
				`mcp__${item.server}__${item.tool}`,
				Json.parse(item.arguments ?? {}),
				mcpResultOf(item),
			);
		case 'web_search': {
			let search: WebSearch;
			try {
				search = WebSearch.parse(item);
			} catch (error) {
				throw new TypeError('Invalid Codex web search item.', { cause: error });
			}

			const { results, ...input } = search;
			const id = item.call_id ?? item.id;
			return typeof results === 'undefined'
				? toolCall(id, item.type, input)
				: toolCall(id, item.type, input, { type: 'structured', value: results });
		}
		case 'tool_call':
		case 'collab_tool_call':
		case 'function_call_output':
		case 'hook_prompt':
		case 'sub_agent_activity':
		case 'todo_list':
		case 'error':
			return [];
	}
}

function toolCall(id: string, name: string, input: JsonValue, result?: ToolResultPart['result']) {
	const messages: Message[] = [
		{
			role: 'assistant',
			parts: [{ type: 'tool_use', observedAt: 'completion', id, name, input }],
		},
	];
	if (typeof result !== 'undefined') {
		messages.push({ role: 'user', parts: [{ type: 'tool_result', toolUseId: id, result }] });
	}
	return messages;
}

/** Codex sends `null` for the absent `error` and `result` that the SDK types as optional. */
function mcpResultOf({ result, error, status }: McpToolCallItem): ToolResultPart['result'] {
	const message = error?.message;
	if (typeof message !== 'undefined') {
		return { type: 'error', text: message } satisfies ToolResultPart['result'];
	}

	const type = status === 'completed' ? 'success' : 'error';
	const content = result?.content;
	if (typeof content === 'undefined') return { type };

	const texts: string[] = [];
	for (const block of content) {
		if (block.type === 'text') texts.push(block.text);
	}

	return texts.length === 0 ? { type } : { type, text: texts.join('\n') };
}
