import { serverDigests } from '#run/chain.ts';
import { digestValue, type SourceDigest } from '#run/digest/index.ts';
import { conversationOf, gradersOf, type Case } from '#run/discover/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { gradingOf, type Grading } from '#run/scores.ts';
import { ownOverrides } from '#run/settings.ts';
import { startOf } from '#run/starts.ts';

type DefinitionInputs = Pick<
	Invocation,
	'settings' | 'servers' | 'codeDigests' | 'judgeDigests' | 'starts'
>;

/** A Pin compares what the Case measures. Enforcement applies to the results of each Invocation. */
export async function caseDefinition(inputs: DefinitionInputs, evalCase: Case) {
	const { plugins, world } = evalCase;
	const messages = conversationOf(evalCase);
	const [first] = messages;
	const { digest: start, external: imported } = startOf(inputs.starts, first);
	const defined = await Promise.all(
		messages.map(
			async message => await messageDefinition(inputs, gradingOf(messages, message)),
		),
	);
	const digest = digestValue({
		world: start,
		plugins,
		servers: serverDigests(inputs.servers, world, 'full'),
		messages: defined.map(({ definition }) => definition),
		scoring: Array.from(gradersOf(evalCase), ({ id, settings: { weight, zeroOnFailure } }) => ({
			id,
			weight,
			zeroOnFailure,
		})),
	});
	const external = [
		...imported,
		...world.flatMap(({ server: { id } }) => inputs.servers.get(id)?.external ?? []),
		...defined.flatMap(({ external }) => external),
	];
	return { digest, external } satisfies SourceDigest;
}

/** Of an earlier message, only its prompt, its overrides, and the Graders that can block a Run affect a later Case. */
async function messageDefinition(
	{ settings, codeDigests, judgeDigests }: DefinitionInputs,
	{ subject, graders, judges }: Grading,
) {
	const digests = codeDigests.get(subject);
	const checks = await Promise.all(
		graders.map(async named => ({ id: named.id, source: await digests.get(named) })),
	);
	const definition = {
		prompt: subject.prompt,
		overrides: ownOverrides(subject.overrides, settings.run.harness),
		checks: Object.fromEntries(checks.map(({ id, source }) => [id, source.digest])),
		judges: judges.map(judge => {
			const { digest } = judgeDigests.get(judge);
			return digest;
		}),
	};
	return { definition, external: checks.flatMap(({ source }) => source.external) };
}
