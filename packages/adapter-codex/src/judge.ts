import { databaseTools, type DatabaseTools } from '@ascendo/adapter/mcp';
import type { JudgeOutcome, JudgeRun, JudgeSetup } from '@ascendo/core/harness';
import { McpServer } from '@modelcontextprotocol/server';
import type { ThreadItem, TurnOptions } from '@openai/codex-sdk';
import type { JsonObject, Writable } from 'type-fest';

import { listen } from './servers.ts';
import {
	codexFor,
	configureCodex,
	runTurn,
	threadOptions,
	type CodexEnvironment,
	type Sandbox,
} from './session/index.ts';
import type { CodexVoteSettings } from './settings.ts';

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
	mcp.registerTool(...query, ({ server, sql }) => ({
		content: [{ type: 'text', text: server.query(sql) }],
	}));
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
	{ prompt, settings, temp, raw, signal, onTotals }: JudgeRun<CodexVoteSettings>,
) {
	const codex = codexFor(environment, temp);
	const thread = codex.startThread(threadOptions(settings, cwd));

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

function verdictOf(
	{ length }: readonly string[],
	items: readonly ThreadItem[],
): JudgeOutcome['result'] {
	if (length > 0) return { type: 'failure', reason: 'session_error' };

	const answer = items.findLast(item => item.type === 'agent_message');
	if (typeof answer === 'undefined') return { type: 'invalid_output', reason: 'missing_output' };

	let value: unknown;
	try {
		value = JSON.parse(answer.text);
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		return { type: 'invalid_output', reason: 'invalid_json' };
	}
	return { type: 'output', value };
}
