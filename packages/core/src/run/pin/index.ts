import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { reportsDirectory } from '#artifacts.ts';
import { compareCodeUnits } from '#order.ts';
import { ifExists } from '#run/files.ts';
import { mergeRunVersions } from '#run/stale.ts';

import { pinOf, type PinSource } from './compare.ts';
import { readPin, writePin } from './file.ts';
import { pinConflictOf, PinConflictError, type PinConflict } from './guard.ts';
import { chooseReport, PinSourceError, type RejectedHarness } from './source.ts';

export { caseDefinition } from './definition.ts';
export { pinConflictOf, pinConflictText, PinConflictError, type PinConflict } from './guard.ts';
export { observationsOf, unionOf } from './observed.ts';
export { realFilesOf, sharedFilesOf } from './shared.ts';
export {
	casesOf,
	comparePin,
	type PinChange,
	type PinComparison,
	type SettingChange,
} from './compare.ts';
export { InvalidPinError, readPin, type Pin, type PinInputs, type PlannedInputs } from './file.ts';
export { PinSourceError, type Rejection } from './source.ts';

interface HarnessSource {
	readonly harness: string;
	readonly source: PinSource;
}

/**
 * For each harness, pins the report whose ID starts with `prefix`, or else its newest complete
 * `full` report of the whole suite, so that the author chooses the reference. A harness without
 * such a report keeps its pin. When no harness has one, the error says why for each.
 */
export async function pinReport(root: string, prefix?: string) {
	const directory = reportsDirectory(root);
	const harnesses = await harnessesIn(directory);
	const choices = await Promise.all(
		harnesses.map(async harness => ({
			harness,
			choice: await chooseReport(join(directory, harness), prefix),
		})),
	);

	const rejected: RejectedHarness[] = [];
	const sources: HarnessSource[] = [];
	for (const { harness, choice } of choices) {
		if ('rejection' in choice) rejected.push({ harness, ...choice });
		else sources.push({ harness, source: choice });
	}
	if (sources.length === 0) throw new PinSourceError(rejected);

	await checkConflicts(root, sources);

	return await Promise.all(
		sources.map(async ({ harness, source }) => {
			const pin = pinOf(source);
			const file = await writePin(root, harness, pin);

			const { baseline, plugin } = pin.versions;
			const versions = mergeRunVersions(baseline, plugin);
			return { harness, file, pin, versions };
		}),
	);
}

/** Reads every pin before any is written, so that a conflict of one harness keeps the pins of all. */
async function checkConflicts(root: string, sources: readonly HarnessSource[]) {
	const pins = await Promise.all(
		sources.map(async ({ harness }) => await readPin(root, harness)),
	);
	const conflicts = sources.reduce<PinConflict[]>(
		(found, { harness, source: { inputs } }, index) => {
			const conflict = pinConflictOf(harness, pins[index], inputs);
			if (typeof conflict !== 'undefined') found.push(conflict);
			return found;
		},
		[],
	);
	if (conflicts.length > 0) throw new PinConflictError(conflicts);
}

/** The harnesses that wrote reports in code unit order. */
async function harnessesIn(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return (entries ?? [])
		.filter(entry => entry.isDirectory())
		.map(({ name }) => name)
		.sort(compareCodeUnits);
}
