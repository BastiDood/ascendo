import type { Message, ToolResultPart } from '@ascendo/core';
import type { McpToolCallItem, ThreadItem } from '@openai/codex-sdk';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

const Json = z.json();

/**
 * Each item that a turn completed as the messages of its thread. The messages keep the order of the
 * items. A command, a patch, and an MCP call each become a tool use with its result. An MCP tool
 * gets the name `mcp__<server>__<tool>` that Claude Code gives it, so that one grader reads both
 * harnesses.
 */
export function normalizeItems(prompt: string, items: readonly ThreadItem[]) {
	const normalized: Message[] = [{ role: 'user', parts: [{ type: 'text', text: prompt }] }];

	for (const next of items.flatMap(item => toMessages(item))) {
		const last = normalized.at(-1);
		if (last?.role === next.role) {
			normalized[normalized.length - 1] = {
				role: last.role,
				parts: [...last.parts, ...next.parts],
			};
		} else {
			normalized.push(next);
		}
	}

	return normalized;
}

function toMessages(item: ThreadItem): Message[] {
	switch (item.type) {
		case 'agent_message':
			return [{ role: 'assistant', parts: [{ type: 'text', text: item.text }] }];
		case 'reasoning':
			return [{ role: 'assistant', parts: [{ type: 'thinking', text: item.text }] }];
		case 'command_execution': {
			const { id, command, aggregated_output: output, exit_code: code, status } = item;
			const failed = status !== 'completed' || code !== 0;
			return toolCall(
				id,
				'shell',
				{ command },
				{ type: failed ? 'error' : 'text', text: output },
			);
		}
		case 'file_change': {
			const { id, changes, status } = item;
			const input = { changes: changes.map(({ path, kind }) => ({ path, kind })) };
			return toolCall(id, 'apply_patch', input, {
				type: status === 'completed' ? 'text' : 'error',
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
		case 'web_search':
		case 'todo_list':
		case 'error':
			return [];
	}
}

function toolCall(id: string, name: string, input: JsonValue, result: ToolResultPart['result']) {
	return [
		{ role: 'assistant', parts: [{ type: 'tool_use', id, name, input }] },
		{ role: 'user', parts: [{ type: 'tool_result', toolUseId: id, result }] },
	] satisfies Message[];
}

/** Codex sends `null` for the absent `error` and `result` that the SDK types as optional. */
function mcpResultOf({ result, error, status }: McpToolCallItem) {
	const message = error?.message;
	if (typeof message !== 'undefined') {
		return { type: 'error', text: message } satisfies ToolResultPart['result'];
	}
	const text = (result?.content ?? [])
		.values()
		.reduce<string[]>((texts, block) => {
			if (block.type === 'text') texts.push(block.text);
			return texts;
		}, [])
		.join('\n');
	// A tool that answered with an error fails the call without an `error`.
	return {
		type: status === 'completed' ? 'text' : 'error',
		text,
	} satisfies ToolResultPart['result'];
}
