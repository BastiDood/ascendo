import { open } from 'node:fs/promises';

import {
	query,
	type Options,
	type SDKMessage,
	type SDKResultMessage,
	type SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';

type Isolation = 'abortController' | 'settingSources' | 'persistSession' | 'strictMcpConfig';

export interface SessionOptions {
	readonly prompt: string;
	readonly options: Omit<Options, Isolation>;
	readonly signal: AbortSignal;
	/** Each message is written as it arrives, so that a session that crashes still leaves its messages. */
	readonly raw: string;
}

/** A session loads no settings, persists nothing, and sees only the MCP servers it is given, so that it cannot depend on the machine it runs on. */
export async function runSession({ prompt, options, signal, raw }: SessionOptions) {
	// The SDK takes a controller instead of a signal, and it aborts that controller when the
	// session closes; the listener goes away with it.
	signal.throwIfAborted();
	const abortController = new AbortController();
	signal.addEventListener('abort', () => abortController.abort(signal.reason), {
		once: true,
		signal: abortController.signal,
	});

	await using handle = await open(raw, 'w');
	const session = query({
		prompt,
		options: {
			...options,
			abortController,
			settingSources: [],
			persistSession: false,
			strictMcpConfig: true,
		},
	});

	const messages: SDKMessage[] = [];
	let init: SDKSystemMessage | undefined;
	let result: SDKResultMessage | undefined;
	try {
		for await (const message of session) {
			messages.push(message);
			await handle.write(`${JSON.stringify(message)}\n`);
			if (message.type === 'system' && message.subtype === 'init') init = message;
			if (message.type === 'result') result = message;
		}
	} catch (error) {
		// The SDK throws after an error result, which already records the failure, and after an
		// abort, whose reason is the error that the check below throws instead.
		if (typeof result === 'undefined' && !signal.aborted) throw error;
	}

	signal.throwIfAborted();
	return { messages, init, result };
}

export type Session = Awaited<ReturnType<typeof runSession>>;

interface SessionDetails {
	model?: SDKSystemMessage['model'];
	apiKeySource?: SDKSystemMessage['apiKeySource'];
	claudeCodeVersion?: SDKSystemMessage['claude_code_version'];
	permissionMode?: SDKSystemMessage['permissionMode'];
	skills?: SDKSystemMessage['skills'];
	outcome?: SDKResultMessage['subtype'];
	turns?: SDKResultMessage['num_turns'];
	durationMs?: SDKResultMessage['duration_ms'];
	costUsd?: SDKResultMessage['total_cost_usd'];
	readonly errors: string[];
}

export function describeSession({ init, result }: Session) {
	const details: SessionDetails = { errors: errorsOf(result) };
	if (typeof init !== 'undefined') {
		details.model = init.model;
		details.apiKeySource = init.apiKeySource;
		details.claudeCodeVersion = init.claude_code_version;
		details.permissionMode = init.permissionMode;
		details.skills = init.skills;
	}
	if (typeof result !== 'undefined') {
		details.outcome = result.subtype;
		details.turns = result.num_turns;
		details.durationMs = result.duration_ms;
		details.costUsd = result.total_cost_usd;
	}
	return details;
}

function errorsOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') return ['The session ended without a result.'];
	if (result.subtype === 'success') return result.is_error ? [result.result] : [];
	return result.errors;
}
