import type { Message, ToolUse, Transcript } from '#contract/grade.ts';

export function createTranscript(parts: Pick<Transcript, 'messages' | 'calls' | 'skills'>) {
	return Object.freeze(new LazyTranscript(parts));
}

interface CalledServer {
	readonly id: string;
	readonly tools: readonly { readonly name: string }[];
}

type ServerCalls<Call> = Readonly<Record<string, readonly Call[]>>;

/**
 * The calls of a session for each server of the suite. They are keyed by server ID and then by tool
 * name. A server that the session did not get records no call. Each of its tools thus has an empty
 * list.
 */
export function suiteCalls<Call>(
	servers: Iterable<CalledServer>,
	calls: Readonly<Record<string, ServerCalls<Call>>>,
) {
	return Object.fromEntries(
		Iterator.from(servers).map(({ id, tools }) => {
			const idle: ServerCalls<Call> = Object.fromEntries(tools.map(({ name }) => [name, []]));
			return [id, calls[id] ?? idle] as const;
		}),
	);
}

/**
 * Every grader of a run shares one transcript, so that each index is computed once on first access.
 */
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
				.reduce<string[]>((texts, part) => {
					if (part.type === 'text') texts.push(part.text);
					return texts;
				}, [])
				.join('\n\n');
}

function collectToolUses(messages: readonly Message[]) {
	return messages
		.values()
		.flatMap(({ parts }) => parts)
		.reduce<ToolUse[]>((uses, part) => {
			if (part.type === 'tool_use') {
				uses.push({ id: part.id, name: part.name, input: part.input });
			}
			return uses;
		}, []);
}
