import { serverDigests } from '#run/chain.ts';
import { digestEntries, digestValue } from '#run/digest/index.ts';
import type { Case, Turn } from '#run/discover/index.ts';
import type { CodeDigests } from '#run/grade/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { ownOverrides } from '#run/settings.ts';
import { startCopyOf } from '#run/starts.ts';

const EMPTY_GRADERS = digestEntries([]);

type DefinitionInputs = Pick<
	Invocation,
	'settings' | 'servers' | 'codeDigests' | 'judgeDigests' | 'starts'
>;

/** A Pin compares what the Case measures. Enforcement applies to the results of each Invocation. */
export async function caseDefinition(
	{ settings, servers, starts, codeDigests, judgeDigests }: DefinitionInputs,
	evalCase: Case,
) {
	return digestValue({
		prompt: evalCase.prompt,
		overrides: ownOverrides(evalCase.overrides, settings.run.harness),
		plugins: evalCase.plugins,
		start: await startDefinition(
			{ starts, codeDigests, judgeDigests },
			evalCase,
			settings.run.harness,
		),
		servers: serverDigests(servers, evalCase.world, 'full'),
		graders: await codeDefinition(codeDigests, evalCase),
		judges: evalCase.judges.map(judge => {
			const { weight, zeroOnFailure } = judge.frontMatter;
			const { digest } = judgeDigests.get(judge);
			return { digest, weight, zeroOnFailure };
		}),
	});
}

/**
 * An uncached Code Grader can read any file in `+graders/` including Judge front matter.
 * Cached checks commit to the narrower set of inputs covered by their grade keys.
 */
async function codeDefinition({ all, checks }: CodeDigests, evalCase: Case) {
	const { graders } = evalCase;
	if (graders.length === 0) return EMPTY_GRADERS;

	const scoring = Object.fromEntries(
		graders
			.values()
			.map(({ id, grader: { weight, zeroOnFailure } }) => [id, { weight, zeroOnFailure }]),
	);

	if (!graders.every(({ grader }) => grader.cache)) {
		return { scoring, digest: await all.get(evalCase) };
	}

	const byId = checks.get(evalCase);
	const digests = await Promise.all(
		graders.map(async grader => [grader.id, await byId.get(grader)] as const),
	);
	return { scoring, checks: Object.fromEntries(digests) };
}

/** A continued case starts from its conversation and the turns before it, not from their recordings. */
async function startDefinition(
	{
		starts,
		codeDigests,
		judgeDigests,
	}: Pick<DefinitionInputs, 'starts' | 'codeDigests' | 'judgeDigests'>,
	evalCase: Case,
	harness: string,
) {
	const { continues } = evalCase;
	if (typeof continues === 'undefined') {
		const { digest } = startCopyOf(starts, evalCase);
		return digest;
	}

	const { conversation } = continues;
	const { digest } = startCopyOf(starts, conversation);
	return digestValue({
		conversation: conversation.id,
		start: digest,
		turns: await Promise.all(
			turnsUpTo(continues).map(async turn => ({
				id: turn.id,
				prompt: turn.prompt,
				overrides: ownOverrides(turn.overrides, harness),
				graders:
					turn.graders.length === 0 ? EMPTY_GRADERS : await codeDigests.all.get(turn),
				judges: turn.judges.map(judge => {
					const { digest } = judgeDigests.get(judge);
					return digest;
				}),
			})),
		),
	});
}

/** The turns from the first one of the conversation to `turn`. */
function turnsUpTo(turn: Turn): readonly Turn[] {
	return typeof turn.parent === 'undefined' ? [turn] : [...turnsUpTo(turn.parent), turn];
}
