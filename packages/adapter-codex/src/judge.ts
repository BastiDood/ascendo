import type { JudgeFailure, JudgeOutcome, JudgeOutput, JudgeRun } from '@ascendo/core/harness';
import type { ThreadItem } from '@openai/codex-sdk';
import type { Writable } from 'type-fest';

import {
	codexFor,
	runTurn,
	sessionSettings,
	threadOptions,
	type Sandbox,
} from './session/index.ts';

/** Read-only, so that a judge cannot change the evidence it grades. */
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
	const settings = sessionSettings(sandbox, overrides);
	// The votes of one attempt share the home and the state directory. They therefore share
	// `CODEX_HOME`.
	const codex = await codexFor(
		sandbox,
		{ home, state, temp },
		{ developer_instructions: instructions },
	);
	const thread = codex.startThread(threadOptions(settings, cwd, 'read-only'));
	// The API takes a strict JSON schema without its `$schema` keyword.
	const { $schema: _, ...outputSchema } = output['~standard'].jsonSchema.output({
		target: 'draft-07',
	});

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
