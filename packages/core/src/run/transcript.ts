import type { Message, ToolUse, Transcript } from '#contract/grade.ts';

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
