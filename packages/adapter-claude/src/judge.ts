import type {
	McpSdkServerConfigWithInstance,
	SDKResultMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { databaseTools, type DatabaseTools } from '@ascendo/adapter/mcp';
import type {
	JudgeFailure,
	JudgeOutcome,
	JudgeOutput,
	JudgeRun,
	JudgeSetup,
} from '@ascendo/core/harness';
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
		mcp.registerTool(...tools.query, async ({ server, sql }) => {
			const text = await server.query(sql);
			return { content: [{ type: 'text', text }] };
		});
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
			systemPrompt: instructions,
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

	if (typeof result === 'undefined') {
		const reason = 'the session ended with no result.';
		return {
			session: description,
			result: { type: 'failure', reason },
		} satisfies JudgeOutcome;
	}

	return {
		session: description,
		totals: reportedTotals(result),
		result: verdictOf(result),
	} satisfies JudgeOutcome;
}

function verdictOf(result: SDKResultMessage) {
	if (result.subtype !== 'success') {
		const reason = `the session ended with \`${result.subtype}\`.`;
		return { type: 'failure', reason } satisfies JudgeFailure;
	}
	// A refusal or an API error on the last request ends with `success`. Its output is no verdict.
	if (result.is_error) {
		const reason = `the session ended with an error: ${result.result}`;
		return { type: 'failure', reason } satisfies JudgeFailure;
	}
	return { type: 'output', value: result.structured_output } satisfies JudgeOutput;
}
