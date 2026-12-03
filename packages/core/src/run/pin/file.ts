import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import type { JsonObject } from 'type-fest';
import { z } from 'zod';

import { pinFile } from '#artifacts.ts';
import { AscendoError } from '#errors.ts';
import { ifExists, writeJson } from '#run/files.ts';
import type { RunVersions } from '#run/stale.ts';

/** Ascendo wrote the settings as JSON, so a read needs no walk of each value. */
const StoredSettings = z.custom<JsonObject>(
	value => typeof value === 'object' && value !== null && !Array.isArray(value),
	'Expected an object.',
);

/** A harness by its ID, with the settings that its sessions start from. */
const HarnessSettings = z.strictObject({ harness: z.string(), settings: StoredSettings });

/** The versions that ran the completed sessions of a condition and cast their votes, in code unit order. */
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

/** The inputs of a pin that are known before any run. */
const PlannedInputs = z.strictObject({
	/** The digest of each plugin of the plugin source, by name. */
	plugins: z.record(z.string(), z.string()),
	run: HarnessSettings,
	/** The definition of each case, by case ID. */
	definitions: z.record(z.string(), CaseInputs),
});
export type PlannedInputs = z.infer<typeof PlannedInputs>;

/** What a pin compares besides the scores; every complete `full` report carries it. */
export const PinInputs = PlannedInputs.extend({
	versions: z.strictObject({ baseline: ConditionVersions, plugin: ConditionVersions }),
});
export type PinInputs = z.infer<typeof PinInputs>;

/** The version of the pin format. */
export const PIN_VERSION = 1;

/** The completed runs of one condition of one case, and the sum of their scores. */
export const PinTally = z.strictObject({ runs: z.number(), total: z.number() });

/** The deliberate reference that each later invocation compares its plugin condition with, and `full` also its baseline condition. */
export const Pin = PinInputs.omit({ definitions: true }).extend({
	version: z.literal(PIN_VERSION),
	/** The ID of the pinned report. */
	report: z.string(),
	/** The start of the pinned invocation. */
	startedAt: z.string(),
	cases: z.array(
		z.strictObject({
			id: z.string(),
			definition: z.string(),
			baseline: PinTally,
			plugin: PinTally,
		}),
	),
});
export type Pin = z.infer<typeof Pin>;

/** Only `asc pin` writes the pin, so a broken one is a hand edit or a merge conflict. */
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

	const { success, data, error } = Pin.safeParse(value);
	if (success) return data;
	throw new InvalidPinError(file, 'It does not match the pin format.', { cause: error });
}

export async function writePin(root: string, harness: string, pin: Pin) {
	const file = pinFile(root, harness);
	await mkdir(dirname(file), { recursive: true });
	await writeJson(file, pin);
	return file;
}
