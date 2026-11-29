import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { reportsDirectory } from '#artifacts.ts';
import { compareCodeUnits } from '#order.ts';
import { ifExists } from '#run/files.ts';

import { pinOf } from './compare.ts';
import { writePin } from './file.ts';
import { chooseReport, PinSourceError } from './source.ts';

export { caseDefinition } from './definition.ts';
export {
	casesOf,
	compareFullPin,
	comparePin,
	pluginCasesOf,
	type FullPinComparison,
	type PinChange,
	type PinComparison,
	type SettingChange,
} from './compare.ts';
export { InvalidPinError, readPin, type Pin, type PinInputs } from './file.ts';
export { PinSourceError, type Rejection } from './source.ts';

/**
 * Pins, for each harness, the report whose ID starts with `prefix`, or else its newest complete
 * `full` report, so that the author chooses the reference. A harness without such a report keeps
 * its pin. When no harness has one, the rejection of the first harness explains why.
 */
export async function pinReport(root: string, prefix?: string) {
	const directory = reportsDirectory(root);
	const harnesses = await harnessesIn(directory);
	const chosen = await Promise.allSettled(
		harnesses.map(async harness => ({
			harness,
			source: await chooseReport(join(directory, harness), prefix),
		})),
	);

	const sources = chosen.flatMap(result => {
		if (result.status === 'fulfilled') return [result.value];
		if (result.reason instanceof PinSourceError) return [];
		throw result.reason;
	});
	if (sources.length === 0) {
		const [first] = chosen;
		throw first?.status === 'rejected'
			? first.reason
			: new PinSourceError({ reason: 'none' }, []);
	}

	return await Promise.all(
		sources.map(async ({ harness, source }) => {
			const pin = pinOf(source);
			const file = await writePin(root, harness, pin);
			return { harness, file, pin };
		}),
	);
}

/** The harnesses that wrote reports, in code unit order. */
async function harnessesIn(directory: string) {
	const entries = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return (entries ?? [])
		.filter(entry => entry.isDirectory())
		.map(({ name }) => name)
		.sort(compareCodeUnits);
}
