import type {
	McpSdkServerConfigWithInstance,
	SDKResultError,
	SDKResultSuccess,
} from '@anthropic-ai/claude-agent-sdk';
import { databaseTools, type DatabaseTools } from '@ascendo/adapter/mcp';
import type { JudgeOutcome, JudgeRun, JudgeSetup } from '@ascendo/core/harness';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { runSession, type Sandbox } from './session/index.ts';
import { reportedTotals } from './session/result.ts';
import type { ClaudeVoteSettings } from './settings.ts';

const ALLOWED = ['Read', 'Grep', 'Glob', 'Bash'];
const TOOLS = [...ALLOWED, 'Write', 'Edit'];

export function prepareJudge(sandbox: Sandbox, setup: JudgeSetup) {
	if (typeof setup.databases === 'undefined') {
		return castVote.bind(null, sandbox, setup, void 0, ALLOWED);
	}

	const tools = databaseTools(setup.databases);
	const {
		describe: [describe],
		query: [query],
	} = tools;
	const allowedTools = [...ALLOWED, `mcp__evidence__${describe}`, `mcp__evidence__${query}`];
	return castVote.bind(null, sandbox, setup, tools, allowedTools);
}

async function castVote(
	sandbox: Sandbox,
	{ instructions, output, home, cwd }: JudgeSetup,
	tools: DatabaseTools | undefined,
	allowedTools: string[],
	{ prompt, settings, temp, raw, signal, onTotals }: JudgeRun<ClaudeVoteSettings>,
) {
	// An in-process MCP server accepts only one active transport.
	await using resources = new AsyncDisposableStack();
	const mcpServers: Record<string, McpSdkServerConfigWithInstance> = {};
	if (typeof tools !== 'undefined') {
		const mcp = new McpServer({ name: 'evidence', version: '0.0.0' });
		resources.defer(async () => {
			await mcp.close();
		});
		mcp.registerTool(...tools.describe, ({ server }) => ({
			content: server.definition.map(text => ({ type: 'text', text })),
		}));
		mcp.registerTool(...tools.query, ({ server, sql }) => ({
			content: [{ type: 'text', text: server.query(sql) }],
		}));
		mcpServers.evidence = { type: 'sdk', name: 'evidence', instance: mcp };
	}

	const { description, result } = await runSession({
		prompt,
		options: {
			...settings,
			cwd,
			tools: TOOLS,
			allowedTools,
			mcpServers,
			systemPrompt: {
				type: 'preset',
				preset: 'claude_code',
				append: instructions,
			},
			// The CLI validates the schema with a draft 7 validator.
			outputFormat: {
				type: 'json_schema',
				schema: output['~standard'].jsonSchema.output({ target: 'draft-07' }),
			},
		},
		kind: 'judge',
		sandbox,
		home,
		temp,
		signal,
		raw,
		onTotals,
	});

	return typeof result === 'undefined'
		? ({
				session: description,
				result: { type: 'failure', reason: 'missing_result' },
			} satisfies JudgeOutcome)
		: ({
				session: description,
				totals: reportedTotals(result),
				result: verdictOf(result),
			} satisfies JudgeOutcome);
}

export function verdictOf(
	result:
		| Pick<SDKResultError, 'subtype'>
		| Pick<SDKResultSuccess, 'subtype' | 'is_error' | 'structured_output'>,
): JudgeOutcome['result'] {
	switch (result.subtype) {
		case 'error_max_structured_output_retries':
			return { type: 'invalid_output', reason: 'structured_output_retries' };
		case 'success':
			// A refusal or an API error can set `is_error` on a successful result.
			if (result.is_error) return { type: 'failure', reason: 'session_error' };
			return typeof result.structured_output === 'undefined'
				? { type: 'invalid_output', reason: 'missing_output' }
				: { type: 'output', value: result.structured_output };
		case 'error_max_turns':
		case 'error_max_budget_usd':
		case 'error_during_execution':
			return { type: 'failure', reason: 'session_error' };
	}
}
