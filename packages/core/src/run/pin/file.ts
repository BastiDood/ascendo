import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { JsonObject } from 'type-fest';
import { z } from 'zod';

import { pinFile } from '#artifacts.ts';
import { AscendoError } from '#errors.ts';
import { CONDITIONS } from '#run/condition.ts';
import { ifExists, writeJson } from '#run/files.ts';
import type { RunVersions } from '#run/stale.ts';

/** Ascendo wrote the settings as JSON. A read thus needs no walk of each value. */
const StoredSettings = z.custom<JsonObject>(
	value => typeof value === 'object' && value !== null && !Array.isArray(value),
	'Expected an object.',
);

/** A harness by its ID and the settings that its sessions start from. */
const HarnessSettings = z.strictObject({ harness: z.string(), settings: StoredSettings });

/** The versions that ran the completed sessions of a condition and cast their votes in code unit order. */
const ConditionVersions = z.strictObject({
	run: z.array(z.string()).readonly(),
	judge: z.array(z.string()).readonly(),
}) satisfies z.ZodType<RunVersions>;

const CaseInputs = z.strictObject({
	/** The `caseDefinition` of the case. */
	digest: z.string(),
	/** The plugins that the case loads. */
	plugins: z.array(z.string()).readonly(),
	/** The files of these plugins that the case imports, relative to the project root. */
	shared: z.array(z.string()).readonly(),
});

/** The digests of a plugin under the plugin scope of the harness, which the observations of its runs compare. */
const PluginInputs = z.strictObject({
	/** The files and the entry as the copy has them. */
	full: z.string(),
	/** The surface of the plugin alone before execution spreads over its set. */
	surface: z.string(),
	scope: z.string(),
	executes: z.boolean(),
	/** The digest of each excerpt by its ID, `<plugin>:<part>:<path>`. */
	excerpts: z.record(z.string(), z.string()),
});

/** The inputs of a pin that are known before any run. */
const PlannedInputs = z.strictObject({
	/** The digests of each plugin of the plugin source by name. */
	plugins: z.record(z.string(), PluginInputs),
	run: HarnessSettings,
	/** The definition of each case by case ID. */
	definitions: z.record(z.string(), CaseInputs),
});
export type PlannedInputs = z.infer<typeof PlannedInputs>;

/** What the runs of a condition of a case observed of one plugin of their set and the digests when they ran. */
const PluginObservation = z.strictObject({
	/** Its surface digest in the set after execution spreads over the set. */
	surface: z.string(),
	scope: z.string(),
	/** Each observed excerpt by its ID and `<plugin>:*` with the full digest when a run observed the plugin whole. */
	excerpts: z.record(z.string(), z.string()),
});

/** The union of what the runs of each condition of a case observed by each plugin of its set. */
const CaseObservations = z.record(z.enum(CONDITIONS), z.record(z.string(), PluginObservation));
export type CaseObservations = z.infer<typeof CaseObservations>;

/** What a pin compares besides the scores; every complete `full` report carries it. */
export const PinInputs = z.strictObject({
	...PlannedInputs.shape,
	versions: z.strictObject({ baseline: ConditionVersions, plugin: ConditionVersions }),
	/** The observations of each case by case ID. They cover its completed and errored runs. */
	observed: z.record(z.string(), CaseObservations),
});
export type PinInputs = z.infer<typeof PinInputs>;

/** The version of the pin format. */
export const PIN_VERSION = 2;

/** The completed runs of one condition of one case and the sum of their scores. */
export const PinTally = z.strictObject({ runs: z.number(), total: z.number() });

const TriggerCounts = z
	.array(
		z.strictObject({
			plugin: z.string(),
			kind: z.enum(['skill', 'agent']),
			name: z.string(),
			fired: z.int().nonnegative(),
			firedMean: z.number().exactOptional(),
			skippedMean: z.number().exactOptional(),
		}),
	)
	.readonly();

/** A Pin can compare mean scores even when it lacks the counts behind the diagnostics. */
export const PluginDetails = z.strictObject({
	passes: z.int().nonnegative(),
	finished: z.int().nonnegative(),
	triggers: z.strictObject({ expected: TriggerCounts, unexpected: TriggerCounts }),
});

const { shape: SharedInputs } = PinInputs.omit({ definitions: true, observed: true });

/** The deliberate reference that each later invocation compares its plugin condition with and `full` also its baseline condition. */
export const Pin = z.strictObject({
	...SharedInputs,
	version: z.literal(PIN_VERSION, {
		error: `This version of Ascendo reads only pin format ${PIN_VERSION}. Delete the pin. Then pin a \`full\` report of this version with \`asc pin\`.`,
	}),
	/** The full digest of each plugin of the plugin source by name. */
	plugins: z.record(z.string(), z.string()),
	/** The ID of the pinned report. */
	report: z.string(),
	/** The start of the pinned invocation. */
	startedAt: z.string(),
	cases: z.array(
		z.strictObject({
			id: z.string(),
			definition: z.string(),
			baseline: PinTally,
			plugin: z.strictObject({ ...PinTally.shape, details: PluginDetails.exactOptional() }),
			observed: CaseObservations,
		}),
	),
});
export type Pin = z.infer<typeof Pin>;

/** Only `asc pin` writes the pin. A broken one is thus a hand edit or a merge conflict. */
export class InvalidPinError extends AscendoError {
	override readonly name = 'InvalidPinError';
	readonly file: string;

	/** `problem` says what is wrong in one sentence; a schema failure adds its issues as the cause. */
	constructor(file: string, problem: string, options?: ErrorOptions) {
		super(
			`${file} is not a valid pin: ${problem} Restore it, or delete it and run \`asc pin\`.`,
			options,
		);
		this.file = file;
	}
}

/** Absent without a pin of `harness`, which leaves the comparison out. */
export async function readPin(root: string, harness: string) {
	const file = pinFile(root, harness);
	const text = await ifExists(async () => await readFile(file, 'utf8'));
	if (typeof text === 'undefined') return;

	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (error) {
		// The stack of a JSON syntax error says nothing to the author.
		throw error instanceof SyntaxError ? new InvalidPinError(file, `${error.message}.`) : error;
	}

	try {
		return Pin.parse(value);
	} catch (error) {
		throw error instanceof z.ZodError
			? new InvalidPinError(file, 'It does not match the pin format.', { cause: error })
			: error;
	}
}

export async function writePin(root: string, harness: string, pin: Pin) {
	const file = pinFile(root, harness);
	await mkdir(dirname(file), { recursive: true });
	await writeJson(file, pin);
	return file;
}
