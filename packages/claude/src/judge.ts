import type { SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import type { JudgeFailure, JudgeOutcome, JudgeOutput, JudgeRun } from '@ascendo/core/adapter';
import type { Writable } from 'type-fest';

import {
	describeSession,
	reportedTotals,
	runSession,
	sessionSettings,
	type Sandbox,
} from './session.ts';

// Read-only, so that a judge cannot change the evidence it grades.
const TOOLS = ['Read', 'Grep', 'Glob'];

export async function runJudge(
	sandbox: Sandbox,
	{ prompt, instructions, output, overrides, home, cwd, raw, signal, onTotals }: JudgeRun,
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
			permissionMode: 'dontAsk',
			// The CLI validates the schema with a draft 7 validator.
			outputFormat: {
				type: 'json_schema',
				schema: output['~standard'].jsonSchema.output({ target: 'draft-07' }),
			},
		},
		sandbox,
		home,
		persist: false,
		signal,
		raw,
		onTotals,
	});

	const { result } = session;
	const outcome: Writable<JudgeOutcome> = {
		session: describeSession(session),
		result: verdictOf(result),
	};
	if (typeof result !== 'undefined') outcome.totals = reportedTotals(result);
	return outcome;
}

function verdictOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') return failure('the session ended with no result.');
	if (result.subtype !== 'success') return failure(`the session ended with ${result.subtype}.`);
	// A refusal or an API error on the last request ends with `success`, and its output is not a verdict.
	return result.is_error
		? failure(`the session ended with an error: ${result.result}`)
		: ({ type: 'output', value: result.structured_output } satisfies JudgeOutput);
}

function failure(reason: string) {
	return { type: 'failure', reason } satisfies JudgeFailure;
}
