import { digestValue } from '#digest.ts';
import { gradingOf, type GraderDigests, type Grading } from '#grading/index.ts';
import type { SourceDigest } from '#sources/index.ts';
import { conversationOf, gradersOf, type Case } from '#suite/discover/index.ts';
import type { HarnessSettings, Start } from '#suite/index.ts';
import { serverDigests } from '#suite/keys.ts';

interface DefinitionInputs {
	readonly run: Pick<HarnessSettings, 'harness'>;
	readonly graders: GraderDigests;
}

/** A Pin compares what the Case measures. Enforcement applies to the results of each Invocation. */
export async function caseDefinition(
	inputs: DefinitionInputs,
	evalCase: Case,
	{ digest: start, external: imported }: Pick<Start, 'digest' | 'external'>,
) {
	const { plugins, world } = evalCase;
	const messages = conversationOf(evalCase);
	const defined = await Promise.all(
		messages.map(
			async message => await messageDefinition(inputs, gradingOf(messages, message)),
		),
	);
	const digest = digestValue({
		world: start,
		plugins,
		servers: serverDigests(world, 'full'),
		messages: defined.map(({ definition }) => definition),
		scoring: Array.from(gradersOf(evalCase), ({ id, settings: { weight, zeroOnFailure } }) => ({
			id,
			weight,
			zeroOnFailure,
		})),
	});
	const external = [
		...imported,
		...world.flatMap(({ server }) => server.external),
		...defined.flatMap(({ external }) => external),
	];
	return { digest, external } satisfies SourceDigest;
}

/** Of an earlier message, only its prompt, its overrides, and the Graders that can block a Run affect a later Case. */
async function messageDefinition(
	{ run, graders: { codeDigests, judgeDigests } }: DefinitionInputs,
	{ subject, graders, judges }: Grading,
) {
	const digests = codeDigests.get(subject);
	const checks = await Promise.all(
		graders.map(async named => ({ id: named.id, source: await digests.get(named) })),
	);
	const definition = {
		prompt: subject.prompt,
		overrides: subject.overrides.get(run.harness) ?? {},
		checks: Object.fromEntries(checks.values().map(({ id, source }) => [id, source.digest])),
		judges: judges.map(judge => {
			const { digest } = judgeDigests.get(judge);
			return digest;
		}),
	};
	return { definition, external: checks.flatMap(({ source }) => source.external) };
}
