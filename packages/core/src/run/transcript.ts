import type {
	SDKAssistantMessage,
	SDKMessage,
	SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';

import type { Message, ToolUse, Transcript, TranscriptPart } from '#contract/grade.ts';

type AssistantBlock = SDKAssistantMessage['message']['content'][number];
type UserContent = SDKUserMessage['message']['content'];
type UserBlock = Exclude<UserContent, string>[number];

interface ToolResultType {
	readonly type: 'tool_result';
}

type ToolResultContent = Extract<UserBlock, ToolResultType>['content'];

const Json = z.json();

/**
 * The SDK emits each content block of a turn as its own message, so consecutive messages of one
 * role merge. Subagent messages are left out, because graders judge the main thread.
 */
export function normalizeMessages(prompt: string, messages: readonly SDKMessage[]) {
	const normalized: Message[] = [{ role: 'user', parts: [{ type: 'text', text: prompt }] }];

	for (const next of messages.flatMap(message => toMessage(message))) {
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

export function createTranscript(parts: Pick<Transcript, 'messages' | 'calls' | 'skills'>) {
	return Object.freeze(new LazyTranscript(parts));
}

/** Every grader of a run shares one transcript, so that each index is computed once, on first access. */
class LazyTranscript implements Transcript {
	readonly messages: Transcript['messages'];
	readonly calls: Transcript['calls'];
	readonly skills: Transcript['skills'];
	#reply: string | undefined;
	#toolUses: readonly ToolUse[] | undefined;

	constructor({ messages, calls, skills }: Pick<Transcript, 'messages' | 'calls' | 'skills'>) {
		this.messages = messages;
		this.calls = calls;
		this.skills = skills;
	}

	get reply() {
		this.#reply ??= findReply(this.messages);
		return this.#reply;
	}

	get toolUses() {
		this.#toolUses ??= Object.freeze(collectToolUses(this.messages));
		return this.#toolUses;
	}
}

function toMessage(message: SDKMessage): Message[] {
	switch (message.type) {
		case 'assistant': {
			const { message: inner, parent_tool_use_id: parent } = message;
			return parent === null
				? [
						{
							role: 'assistant',
							parts: inner.content.flatMap(block => toAssistantPart(block)),
						},
					]
				: [];
		}
		case 'user': {
			const { message: inner, parent_tool_use_id: parent } = message;
			return parent === null ? [{ role: 'user', parts: toUserParts(inner.content) }] : [];
		}
		case 'auth_status':
		case 'conversation_reset':
		case 'prompt_suggestion':
		case 'rate_limit_event':
		case 'result':
		case 'stream_event':
		case 'system':
		case 'tool_progress':
		case 'tool_use_summary':
			return [];
	}
}

function toAssistantPart(block: AssistantBlock): TranscriptPart[] {
	switch (block.type) {
		case 'text':
			return [{ type: 'text', text: block.text }];
		case 'thinking':
			return [{ type: 'thinking', text: block.thinking }];
		case 'tool_use':
			return [
				{
					type: 'tool_use',
					id: block.id,
					name: block.name,
					input: Json.parse(block.input),
				},
			];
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
			return [];
	}
}

function toUserParts(content: UserContent) {
	return typeof content === 'string'
		? [{ type: 'text', text: content } satisfies TranscriptPart]
		: content.flatMap(block => toUserPart(block));
}

function toUserPart(block: UserBlock): TranscriptPart[] {
	switch (block.type) {
		case 'text':
			return [{ type: 'text', text: block.text }];
		case 'tool_result': {
			const { tool_use_id: toolUseId, content, is_error: isError } = block;
			const text = textOf(content);
			const type = isError === true ? 'error' : 'text';

			return [{ type: 'tool_result', toolUseId, result: { type, text } }];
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
			return [];
	}
}

function textOf(content: ToolResultContent) {
	if (typeof content === 'undefined') return '';
	return typeof content === 'string'
		? content
		: content
				.values()
				.flatMap(block => (block.type === 'text' ? [block.text] : []))
				.toArray()
				.join('\n');
}

function findReply(messages: readonly Message[]) {
	const last = messages.findLast(({ role }) => role === 'assistant');
	return typeof last === 'undefined'
		? ''
		: last.parts
				.values()
				.flatMap(part => (part.type === 'text' ? [part.text] : []))
				.toArray()
				.join('\n\n');
}

function collectToolUses(messages: readonly Message[]) {
	return messages
		.values()
		.flatMap(({ parts }) => parts)
		.flatMap(part =>
			part.type === 'tool_use' ? [{ id: part.id, name: part.name, input: part.input }] : [],
		)
		.toArray();
}
