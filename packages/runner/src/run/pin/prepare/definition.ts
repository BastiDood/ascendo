import { Memo } from '@ascendo/adapter/memo';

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
	turns: TurnDefinitions,
	evalCase: Case,
) {
	const { continues } = evalCase;
	let start: string;
	if (typeof continues === 'undefined') ({ digest: start } = startCopyOf(starts, evalCase));
	else start = await turns.get(continues);

	return digestValue({
		prompt: evalCase.prompt,
		overrides: ownOverrides(evalCase.overrides, settings.run.harness),
		plugins: evalCase.plugins,
		start,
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

export type TurnDefinitions = ReturnType<typeof turnDefinitions>;

/**
 * What the Recordings of each Turn measure. A Turn starts from its conversation or from the Turn
 * before it, not from a Recording. A Case that continues the Turn starts from its definition.
 */
export function turnDefinitions({
	settings: {
		run: { harness },
	},
	servers,
	starts,
	codeDigests,
	judgeDigests,
}: DefinitionInputs) {
	const definitions = new Memo<Turn, Promise<string>>(define);
	return definitions;

	// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- a definition contains the one before it
	async function define(turn: Turn): Promise<string> {
		const { id, conversation, parent, prompt, overrides, plugins, world, graders, judges } =
			turn;
		let start: string;
		if (typeof parent === 'undefined') ({ digest: start } = startCopyOf(starts, conversation));
		else start = await definitions.get(parent);

		return digestValue({
			conversation: conversation.id,
			turn: id,
			prompt,
			overrides: ownOverrides(overrides, harness),
			plugins,
			servers: serverDigests(servers, world, 'full'),
			start,
			graders: graders.length === 0 ? EMPTY_GRADERS : await codeDigests.all.get(turn),
			judges: judges.map(judge => {
				const { digest } = judgeDigests.get(judge);
				return digest;
			}),
		});
	}
}
