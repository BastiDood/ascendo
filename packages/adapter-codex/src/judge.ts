import { databaseTools, type DatabaseTools } from '@ascendo/adapter/mcp';
import type {
	JudgeFailure,
	JudgeOutcome,
	JudgeOutput,
	JudgeRun,
	JudgeSetup,
} from '@ascendo/core/harness';
import { McpServer } from '@modelcontextprotocol/server';
import type { ThreadItem, TurnOptions } from '@openai/codex-sdk';
import type { JsonObject, Writable } from 'type-fest';

import { listen } from './servers.ts';
import {
	codexFor,
	configureCodex,
	runTurn,
	sessionSettings,
	threadOptions,
	type CodexEnvironment,
	type Sandbox,
} from './session/index.ts';

/** All Votes on the same Evidence use the same endpoints and config. */
export async function prepareJudge(
	sandbox: Sandbox,
	{ instructions, output, home, cwd, state, databases, resources }: JudgeSetup,
) {
	const mcpServers: JsonObject = {};
	if (typeof databases !== 'undefined') {
		const tools = databaseTools(databases);
		mcpServers.evidence = await listen(resources, evidenceServer.bind(null, tools));
	}

	const environment = await configureCodex(
		sandbox,
		{ home, state },
		{ developer_instructions: instructions, mcp_servers: mcpServers },
	);
	// The API takes a strict JSON schema without its `$schema` keyword.
	const { $schema: _, ...outputSchema } = output['~standard'].jsonSchema.output({
		target: 'draft-07',
	});

	return castVote.bind(null, { sandbox, environment, cwd, outputSchema });
}

function evidenceServer({ describe, query }: DatabaseTools) {
	const mcp = new McpServer({ name: 'evidence', version: '0.0.0' });
	mcp.registerTool(...describe, ({ server }) => ({
		content: server.definition.map(text => ({ type: 'text', text })),
	}));
	mcp.registerTool(...query, async ({ server, sql }) => {
		const text = await server.query(sql);
		return { content: [{ type: 'text', text }] };
	});
	return mcp;
}

interface PreparedJudge {
	readonly sandbox: Sandbox;
	readonly environment: CodexEnvironment;
	readonly cwd: string;
	readonly outputSchema: TurnOptions['outputSchema'];
}

async function castVote(
	{ sandbox, environment, cwd, outputSchema }: PreparedJudge,
	{ prompt, overrides, temp, raw, signal, onTotals }: JudgeRun,
) {
	const settings = sessionSettings(sandbox, overrides);
	const codex = codexFor(environment, temp);
	const thread = codex.startThread(threadOptions(settings, cwd, 'read-only'));

	const turn = await runTurn({
		sandbox,
		thread,
		prompt,
		model: settings.model,
		outputSchema,
		raw,
		signal,
		onTotals,
	});

	const outcome: Writable<JudgeOutcome> = {
		session: turn.session,
		result: verdictOf(turn.session.errors, turn.items),
	};
	if (typeof turn.totals !== 'undefined') outcome.totals = turn.totals;

	return outcome;
}

function verdictOf(errors: readonly string[], items: readonly ThreadItem[]) {
	if (errors.length > 0) {
		const reason = `the session ended with an error: ${errors.join(' ')}`;
		return { type: 'failure', reason } satisfies JudgeFailure;
	}

	const answer = items.findLast(item => item.type === 'agent_message');
	if (typeof answer === 'undefined') {
		const reason = 'the session ended without an answer.';
		return { type: 'failure', reason } satisfies JudgeFailure;
	}

	try {
		const value: unknown = JSON.parse(answer.text);
		return { type: 'output', value } satisfies JudgeOutput;
	} catch (error) {
		if (error instanceof SyntaxError) {
			const reason = `the answer is not JSON (${error.message}): ${answer.text}`;
			return { type: 'failure', reason } satisfies JudgeFailure;
		}
		throw error;
	}
}
