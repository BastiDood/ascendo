import { join } from 'node:path';

import { reportsDirectory } from '#artifacts.ts';
import { AscendoError } from '@ascendo/core';
import { compareCodeUnits } from '@ascendo/adapter/order';
import { HarnessId } from '#run/harness-id.ts';
import { ownCheckout, shareCheckout } from '#run/lock/index.ts';
import { mergeRunVersions } from '#run/stale.ts';
import { accepts } from '#schema.ts';

import { pinOf } from './compare.ts';
import type { Pin } from './file.ts';
import { pinConflictOf, PinConflictError } from './guard.ts';
import {
	loadSnapshot,
	readPin,
	resolveSnapshot,
	retain,
	selection,
	selectSnapshot,
	snapshotNames,
	snapshotEntries,
	type Snapshot,
} from './history.ts';
import { chooseReport, PinSourceError } from './source.ts';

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
export { readPin } from './history.ts';
export { InvalidPinError, type Pin, type PinInputs, type PlannedInputs } from './file.ts';
export { PinSourceError, type Rejection } from './source.ts';

interface PinSelection {
	readonly root: string;
	readonly harness: string;
	readonly prefix: string;
}

const validHarness = accepts(HarnessId);

/** Only a local report supplies the complete inputs for the conflict check. */
export async function pinReport(selection: PinSelection) {
	const { root, harness, prefix } = selection;
	checkSelection(harness, prefix);

	const result = await promote(selection);
	if ('pin' in result) return result;

	// Suggestions read only reports that existed before the exclusive lock was released.
	using _ = await shareCheckout(root);
	throw new PinSourceError(harness, result.rejection, await result.recent());
}

async function promote({ root, harness, prefix }: PinSelection) {
	using _ = await ownCheckout(root);

	const choice = await chooseReport(join(reportsDirectory(root), harness), prefix);
	if (typeof choice.snapshot === 'undefined') return choice;

	const { source, snapshot } = choice;
	if (source.inputs.run.harness !== harness) {
		throw new AscendoError('The report belongs to a different Harness.');
	}

	const current = await readPin(root, harness, snapshot);
	const conflict = pinConflictOf(harness, source.inputs, current);
	if (typeof conflict !== 'undefined') throw new PinConflictError(conflict);

	const pin = pinOf(source);
	await retain(root, pin, snapshot, current);
	return await activate(root, pin, snapshot);
}

/** List by evaluation time. Selection never depends on that order. */
export async function listPins(root: string, harness: string) {
	checkSelection(harness);
	using _ = await shareCheckout(root);

	const current = await selection(root, harness);
	if (typeof current !== 'undefined') await loadSnapshot(root, harness, current);

	const history = snapshotEntries('', await snapshotNames(root, harness), current);
	const entries = history.toArray().sort(({ name: a }, { name: b }) => compareCodeUnits(a, b));

	return entries.map(entry => ({
		report: entry.report,
		startedAt: entry.startedAt,
		current: entry.name === current?.name,
	}));
}

/** Restore a committed Pin without consulting reports or the Store. */
export async function selectPin({ root, harness, prefix }: PinSelection) {
	checkSelection(harness, prefix);
	using _ = await ownCheckout(root);

	const entry = resolveSnapshot(prefix, await snapshotNames(root, harness));
	const pin = await loadSnapshot(root, harness, entry);
	return await activate(root, pin, entry);
}

function checkSelection(harness: string, prefix?: string) {
	if (!validHarness(harness)) throw new AscendoError(`Invalid Harness ID: ${harness}.`);
	if (typeof prefix !== 'undefined' && !/^[0-9a-fA-F]{1,32}$/v.test(prefix)) {
		throw new AscendoError('Give a report ID or its hexadecimal prefix.');
	}
}

async function activate(root: string, pin: Pin, entry: Snapshot) {
	const file = await selectSnapshot(root, pin.run.harness, entry);
	const { baseline, plugin } = pin.versions;
	return { file, pin, versions: mergeRunVersions(baseline, plugin) };
}
