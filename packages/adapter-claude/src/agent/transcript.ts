import type {
	SDKAssistantMessage,
	SDKMessage,
	SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type { Message, TranscriptPart } from '@ascendo/core';
import type { Writable } from 'type-fest';

import type { MissedMessage } from './missed.ts';

type AssistantBlock = SDKAssistantMessage['message']['content'][number];
type UserContent = SDKUserMessage['message']['content'];
type UserBlock = Exclude<UserContent, string>[number];

interface ToolResultType {
	readonly type: 'tool_result';
}

type ToolResultContent = Extract<UserBlock, ToolResultType>['content'];

interface AssistantFrame extends Pick<
	SDKAssistantMessage,
	'type' | 'uuid' | 'parent_tool_use_id' | 'aborted' | 'supersedes' | 'error'
> {
	readonly message: Pick<SDKAssistantMessage['message'], 'id' | 'content'>;
}

type Frame = AssistantFrame | MissedMessage | Exclude<SDKMessage, SDKAssistantMessage>;

interface PendingMessage extends Writable<Message> {
	parts: TranscriptPart[];
}

/** Claude emits each block separately. Only blocks of the same response share a reply. */
export function normalizeMessages(prompt: string, messages: readonly Frame[]) {
	let current: PendingMessage = { role: 'user', parts: [{ type: 'text', text: prompt }] };
	const normalized: Message[] = [current];
	let responseId: string | undefined;
	for (const frame of mainFrames(messages)) {
		if (frame.type === 'user') {
			if (current.role !== 'user') {
				current = { role: 'user', parts: [] };
				normalized.push(current);
			}
			for (const part of userPartsOf(frame.message.content)) current.parts.push(part);
			continue;
		}

		const { id, content } = frame.message;
		if (current.role !== 'assistant' || responseId !== id) {
			responseId = id;
			current = { role: 'assistant', parts: [] };
			normalized.push(current);
		}
		if (typeof frame.error === 'string') current.error = frame.error;
		if (frame.aborted === true) current.phase = 'partial_answer';
		for (const block of content) {
			const part = toAssistantPart(block);
			if (typeof part !== 'undefined') current.parts.push(part);
		}
	}

	return normalized;
}

/** A replacement can withdraw individual assistant blocks and the Tool results they produced. */
function* mainFrames(messages: readonly Frame[]) {
	const replaced = new Set<string>();
	for (const frame of messages) {
		if (frame.type !== 'assistant' || frame.parent_tool_use_id !== null) continue;
		if (typeof frame.supersedes === 'undefined') continue;

		for (const id of frame.supersedes) replaced.add(id);
	}

	for (const frame of messages) {
		switch (frame.type) {
			case 'assistant':
			case 'user':
				if (frame.parent_tool_use_id !== null) continue;
				// A thread of a workflow has no parent call.
				if ('agent_id' in frame && typeof frame.agent_id === 'string') continue;
				if (typeof frame.uuid === 'string' && replaced.has(frame.uuid)) continue;
				yield frame;
				break;
			case 'auth_status':
			case 'conversation_reset':
			case 'prompt_suggestion':
			case 'rate_limit_event':
			case 'result':
			case 'stream_event':
			case 'system':
			case 'tool_progress':
			case 'tool_use_summary':
				break;
		}
	}
}

function* userPartsOf(content: UserContent) {
	if (typeof content === 'string') {
		yield { type: 'text', text: content } satisfies TranscriptPart;
		return;
	}
	for (const block of content) {
		const part = toUserPart(block);
		if (typeof part !== 'undefined') yield part;
	}
}

function toUserPart(block: UserBlock): TranscriptPart | undefined {
	switch (block.type) {
		case 'text':
			return { type: 'text', text: block.text };
		case 'tool_result': {
			const { tool_use_id: toolUseId, content, is_error: isError } = block;
			const text = textOf(content);
			const type = isError === true ? 'error' : 'success';

			return {
				type: 'tool_result',
				toolUseId,
				result: typeof text === 'undefined' ? { type } : { type, text },
			};
		}
		case 'bash_code_execution_tool_result':
		case 'code_execution_tool_result':
		case 'container_upload':
		case 'document':
		case 'image':
		case 'redacted_thinking':
		case 'search_result':
		case 'server_tool_use':
		case 'text_editor_code_execution_tool_result':
		case 'thinking':
		case 'tool_search_tool_result':
		case 'tool_use':
		case 'web_fetch_tool_result':
		case 'web_search_tool_result':
			break;
	}
}

function textOf(content: ToolResultContent) {
	if (typeof content !== 'object') return content;

	const texts: string[] = [];
	for (const block of content) {
		if (block.type === 'text') texts.push(block.text);
	}

	if (texts.length > 0) return texts.join('\n');
}

function toAssistantPart(block: AssistantBlock): TranscriptPart | undefined {
	switch (block.type) {
		case 'text':
			return { type: 'text', text: block.text };
		case 'thinking':
			return { type: 'thinking', text: block.thinking };
		case 'tool_use':
			return {
				type: 'tool_use',
				id: block.id,
				name: block.name,
				input: block.input,
			};
		case 'advisor_tool_result':
		case 'bash_code_execution_tool_result':
		case 'code_execution_tool_result':
		case 'compaction':
		case 'container_upload':
		case 'fallback':
		case 'mcp_tool_listing':
		case 'mcp_tool_result':
		case 'mcp_tool_use':
		case 'redacted_thinking':
		case 'server_tool_use':
		case 'text_editor_code_execution_tool_result':
		case 'tool_search_tool_result':
		case 'web_fetch_tool_result':
		case 'web_search_tool_result':
			break;
	}
}
