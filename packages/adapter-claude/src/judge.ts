import type { SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import type { JudgeFailure, JudgeOutcome, JudgeOutput, JudgeRun } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import { runSession, sessionSettings, type Sandbox } from './session/index.ts';

// Read-only, so that a judge cannot change the evidence it grades.
const TOOLS = ['Read', 'Grep', 'Glob'];

export async function runJudge(
	sandbox: Sandbox,
	{
		prompt,
		instructions,
		output,
		overrides,
		home,
		temp,
		cwd,
		state,
		raw,
		signal,
		onTotals,
	}: JudgeRun,
) {
	const session = await runSession({
		prompt,
		options: {
			...sessionSettings(sandbox, overrides),
			cwd,
			tools: TOOLS,
			allowedTools: TOOLS,
			mcpServers: {},
			systemPrompt: instructions,
			// The CLI validates the schema with a draft 7 validator.
			outputFormat: {
				type: 'json_schema',
				schema: output['~standard'].jsonSchema.output({ target: 'draft-07' }),
			},
		},
		plugins: [],
		permissionMode: 'dontAsk',
		sandbox,
		home,
		temp,
		state,
		persist: false,
		signal,
		raw,
		onTotals,
	});

	const outcome: Writable<JudgeOutcome> = {
		session: session.description,
		result: verdictOf(session.result),
	};
	if (typeof session.totals !== 'undefined') outcome.totals = session.totals;

	return outcome;
}

function verdictOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') {
		const reason = 'the session ended with no result.';
		return { type: 'failure', reason } satisfies JudgeFailure;
	}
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
