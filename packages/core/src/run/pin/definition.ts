import { digestValue } from '#run/digest/index.ts';
import type { Case, Turn } from '#run/discover/index.ts';
import { resolveJudge } from '#run/grade/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { settingsValue } from '#run/settings.ts';

/**
 * What a case asks and how it is graded, without the plugin, the Agent SDK, and the run and mock
 * settings, so that a pin still matches the case after an upgrade. A judge that falls back to the
 * run settings changes with them, because it grades differently.
 */
export async function caseDefinition(invocation: Invocation, evalCase: Case) {
	const { digests, settings, graderDigests, startDigests } = invocation;
	const [start, graders] = await Promise.all([
		startDefinition(startDigests, evalCase),
		graderDigests.get(evalCase),
	]);

	return digestValue({
		prompt: evalCase.prompt,
		overrides: evalCase.overrides,
		plugins: evalCase.plugins,
		start,
		servers: digests.servers,
		graders,
		judges: evalCase.judges.map(({ id, frontMatter }) => {
			const { settings: resolved, votes } = resolveJudge(settings.judge, frontMatter);
			return { id, settings: settingsValue(resolved), votes };
		}),
	});
}

/** A continued case starts from its conversation and the turns before it, not from their recordings. */
async function startDefinition(
	startDigests: Invocation['startDigests'],
	{ directory, continues }: Case,
) {
	if (typeof continues === 'undefined') return await startDigests.get(directory);

	const { conversation } = continues;
	return digestValue({
		conversation: conversation.id,
		start: await startDigests.get(conversation.directory),
		turns: turnsUpTo(continues).map(({ id, prompt, overrides }) => ({ id, prompt, overrides })),
	});
}

/** The turns from the first one of the conversation to `turn`. */
function turnsUpTo(turn: Turn): readonly Turn[] {
	return typeof turn.parent === 'undefined' ? [turn] : [...turnsUpTo(turn.parent), turn];
}
