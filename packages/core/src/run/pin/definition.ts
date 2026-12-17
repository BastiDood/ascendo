import type { FailureSettings } from '#contract/grade.ts';
import { digestValue } from '#run/digest/index.ts';
import { ownOverrides, type Case, type Turn } from '#run/discover/index.ts';
import { resolveJudge } from '#run/grade/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { serverDigests } from '#run/launch.ts';
import { startCopyOf } from '#run/starts.ts';

/**
 * What a case asks and how it is graded. It leaves out the plugin, the harness, and the run
 * settings, so that a pin still matches the case after an upgrade. A judge that falls back to the
 * run settings changes with them because it grades differently.
 */
export async function caseDefinition(
	{
		settings,
		servers,
		graderDigests,
		starts,
	}: Pick<Invocation, 'settings' | 'servers' | 'graderDigests' | 'starts'>,
	evalCase: Case,
) {
	return digestValue({
		prompt: evalCase.prompt,
		overrides: ownOverrides(evalCase.overrides, settings.run.harness),
		plugins: evalCase.plugins,
		start: startDefinition(starts, evalCase, settings.run.harness),
		servers: serverDigests(servers, evalCase.world, 'full'),
		graders: graderDefinition(await graderDigests.get(evalCase), evalCase),
		judges: evalCase.judges.map(judge => {
			const { overrides, votes } = resolveJudge(settings.judge.harness, judge);
			return { id: judge.id, harness: settings.judge, overrides, votes };
		}),
	});
}

/** Only enabled settings add to the source digest. An overridden default leaves no trace. */
function graderDefinition(files: string, { graders, judges }: Case) {
	const zeroOnFailure: string[] = [];
	const propagateOnFailure: string[] = [];
	for (const { id, grader } of graders) collect(id, grader);

	for (const { id, frontMatter } of judges) collect(id, frontMatter);
	function collect(
		id: string,
		{ zeroOnFailure: zero, propagateOnFailure: propagate }: FailureSettings,
	) {
		if (zero) zeroOnFailure.push(id);
		if (propagate) propagateOnFailure.push(id);
	}
	return zeroOnFailure.length === 0 && propagateOnFailure.length === 0
		? files
		: { files, zeroOnFailure, propagateOnFailure };
}

/** A continued case starts from its conversation and the turns before it, not from their recordings. */
function startDefinition(starts: Invocation['starts'], evalCase: Case, harness: string) {
	const { continues } = evalCase;
	const { digest } = startCopyOf(starts, continues?.conversation ?? evalCase);
	if (typeof continues === 'undefined') return digest;

	const { conversation } = continues;
	return digestValue({
		conversation: conversation.id,
		start: digest,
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
