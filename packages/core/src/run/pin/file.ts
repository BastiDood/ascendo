import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

import { pinFile } from '#artifacts.ts';
import { AscendoError } from '#errors.ts';
import { ifExists, writeJson } from '#run/files.ts';

/** The model settings as `settingsValue` gives them. */
const SettingsValue = z.strictObject({
	model: z.string(),
	effort: z.string().nullable(),
	thinking: z.json().nullable(),
});

/** What a pin compares besides the scores; every complete `full` report carries it. */
export const PinInputs = z.strictObject({
	/** The harness version. */
	harness: z.string(),
	/** The digest of each plugin of the plugin source, by name. */
	plugins: z.record(z.string(), z.string()),
	run: SettingsValue,
	/** The `caseDefinition` of each case, by case ID. */
	definitions: z.record(z.string(), z.string()),
});
export type PinInputs = z.infer<typeof PinInputs>;

/** The version of the pin format. */
export const PIN_VERSION = 1;

/** The completed runs of one arm of one case, and the sum of their scores. */
export const PinTally = z.strictObject({ runs: z.number(), total: z.number() });

/** The deliberate reference that each later invocation compares its plugin arm with, and `full` also its baseline arm. */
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
			plugin: PinTally,
			baseline: PinTally,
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
		super(`${file} is not a valid pin: ${problem} Run asc pin to write it again.`, options);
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
