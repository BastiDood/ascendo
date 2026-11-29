import { digestValue } from '#run/digest/index.ts';
import type { Case, Turn } from '#run/discover/index.ts';
import { resolveJudge } from '#run/grade/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { ownOverrides } from '#run/launch.ts';

/**
 * What a case asks and how it is graded, without the plugin, the harness, and the run settings, so
 * that a pin still matches the case after an upgrade. A judge that falls back to the run settings
 * changes with them, because it grades differently.
 */
export async function caseDefinition(invocation: Invocation, evalCase: Case) {
	const { digests, settings, graderDigests, startDigests } = invocation;
	const [start, graders] = await Promise.all([
		startDefinition(startDigests, evalCase, settings.run.harness),
		graderDigests.get(evalCase),
	]);

	return digestValue({
		prompt: evalCase.prompt,
		overrides: ownOverrides(evalCase.overrides, settings.run.harness),
		plugins: evalCase.plugins,
		start,
		servers: digests.servers,
		graders,
		judges: evalCase.judges.map(judge => {
			const { overrides, votes } = resolveJudge(settings.judge.harness, judge);
			return { id: judge.id, harness: settings.judge, overrides, votes };
		}),
	});
}

/** A continued case starts from its conversation and the turns before it, not from their recordings. */
async function startDefinition(
	startDigests: Invocation['startDigests'],
	{ directory, continues }: Case,
	harness: string,
) {
	if (typeof continues === 'undefined') return await startDigests.get(directory);

	const { conversation } = continues;
	return digestValue({
		conversation: conversation.id,
		start: await startDigests.get(conversation.directory),
		turns: turnsUpTo(continues).map(({ id, prompt, overrides }) => ({
			id,
			prompt,
			overrides: ownOverrides(overrides, harness),
		})),
	});
}

/** The turns from the first one of the conversation to `turn`. */
function turnsUpTo(turn: Turn): readonly Turn[] {
	return typeof turn.parent === 'undefined' ? [turn] : [...turnsUpTo(turn.parent), turn];
}
