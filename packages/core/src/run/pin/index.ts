import { reportsDirectory } from '#artifacts.ts';

import { pinOf } from './compare.ts';
import { writePin } from './file.ts';
import { chooseReport } from './source.ts';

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
 * Pins the report whose ID starts with `prefix`, or else the newest complete `full` report, so that
 * the author chooses the reference.
 */
export async function pinReport(root: string, prefix?: string) {
	const pin = pinOf(await chooseReport(reportsDirectory(root), prefix));
	const file = await writePin(root, pin);
	return { file, pin };
}
