import {
	query,
	type McpServerConfig,
	type SDKMessage,
	type SDKResultMessage,
	type SDKSystemMessage,
} from '@anthropic-ai/claude-agent-sdk';

import type { RunSettings } from '#index.ts';

export interface SessionOptions {
	readonly cwd: string;
	readonly prompt: string;
	readonly plugin: string;
	readonly servers: Readonly<Record<string, McpServerConfig>>;
	readonly settings: RunSettings;
	readonly signal: AbortSignal;
	readonly onMessage: (message: SDKMessage) => Promise<void>;
}

/** The session loads no settings, persists nothing, and sees only the fake servers, so that a run cannot depend on the machine it runs on. */
export async function runSession({
	cwd,
	prompt,
	plugin,
	servers,
	settings,
	signal,
	onMessage,
}: SessionOptions) {
	// The SDK takes a controller instead of a signal, and it aborts that controller when the
	// session closes; the listener goes away with it.
	signal.throwIfAborted();
	const abortController = new AbortController();
	signal.addEventListener('abort', () => abortController.abort(signal.reason), {
		once: true,
		signal: abortController.signal,
	});

	const session = query({
		prompt,
		options: {
			...settings,
			cwd,
			abortController,
			settingSources: [],
			persistSession: false,
			strictMcpConfig: true,
			plugins: [{ type: 'local', path: plugin }],
			mcpServers: servers,
			systemPrompt: { type: 'preset', preset: 'claude_code' },
			permissionMode: 'auto',
		},
	});

	const messages: SDKMessage[] = [];
	let init: SDKSystemMessage | undefined;
	let result: SDKResultMessage | undefined;
	try {
		for await (const message of session) {
			messages.push(message);
			await onMessage(message);
			if (message.type === 'system' && message.subtype === 'init') init = message;
			if (message.type === 'result') result = message;
		}
	} catch (error) {
		// The SDK throws after an error result; the result already records the failure of the run.
		if (typeof result === 'undefined') throw error;
	}

	return { messages, init, result };
}

export type Session = Awaited<ReturnType<typeof runSession>>;
