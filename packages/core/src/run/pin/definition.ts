import { digestValue } from '#run/digest/index.ts';
import { ownOverrides, type Case, type Turn } from '#run/discover/index.ts';
import { judgeInputs, traceInputs } from '#run/grade/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { serverDigests } from '#run/launch.ts';
import { startCopyOf } from '#run/starts.ts';

type DefinitionInputs = Pick<
	Invocation,
	'settings' | 'servers' | 'graderDigests' | 'checkDigests' | 'starts'
>;

/** A Pin compares what the Case measures. Enforcement applies to the results of each Invocation. */
export async function caseDefinition(inputs: DefinitionInputs, evalCase: Case) {
	const { settings, servers, starts } = inputs;
	return digestValue({
		prompt: evalCase.prompt,
		overrides: ownOverrides(evalCase.overrides, settings.run.harness),
		plugins: evalCase.plugins,
		start: startDefinition(starts, evalCase, settings.run.harness),
		servers: serverDigests(servers, evalCase.world, 'full'),
		graders: await codeDefinition(inputs, evalCase),
		judges: evalCase.judges.map(judge => {
			const { weight, zeroOnFailure } = judge.frontMatter;
			return { inputs: judgeInputs(settings.judge, judge), weight, zeroOnFailure };
		}),
	});
}

/**
 * An uncached Code Grader can read any file in `+graders/` including Judge front matter.
 * Cached checks commit to the narrower set of inputs covered by their grade keys.
 */
async function codeDefinition(
	{ servers, graderDigests, checkDigests }: DefinitionInputs,
	evalCase: Case,
) {
	const { graders } = evalCase;
	if (graders.length === 0) return null;

	const scoring = Object.fromEntries(
		graders
			.values()
			.map(({ id, grader: { weight, zeroOnFailure } }) => [id, { weight, zeroOnFailure }]),
	);
	const trace = traceInputs(servers);
	if (!graders.every(({ grader }) => grader.cache)) {
		return { scoring, trace, files: await graderDigests.get(evalCase) };
	}

	const checks = checkDigests.get(evalCase);
	const sources = await Promise.all(
		graders.map(async ({ id }) => [id, await checks.get(id)] as const),
	);
	return { scoring, trace, files: Object.fromEntries(sources) };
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
