import { compareCodeUnits } from '@ascendo/adapter/order';
import { AscendoError } from '@ascendo/core';

import { listReports, type ReportFile } from '#report.ts';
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
	retain,
	selection,
	selectSnapshot,
	snapshotNames,
	snapshotEntries,
	type Snapshot,
} from './history.ts';
import {
	latestReport,
	pickSource,
	pinnableOf,
	PinSourceError,
	readPinSource,
	recentReports,
	type FullSource,
	type Rejection,
} from './source.ts';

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
	readonly prefix?: string;
}

const validHarness = accepts(HarnessId);

/** Set the current Pin to a retained snapshot or promote an eligible local report. */
export async function setPin(selection: PinSelection) {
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

	const files = await listReports(root, harness);
	const read = readPinSource.bind(null, harness);

	if (typeof prefix === 'undefined') {
		const latest = await latestReport(files, read);
		if ('reason' in latest) throw new PinSourceError(harness, latest, []);
		return await retainReport(root, latest);
	}

	const choice = pickSource(snapshotEntries(await snapshotNames(root, harness)), files, prefix);
	if ('report' in choice) {
		const pin = await loadSnapshot(root, harness, choice);
		return await activate(root, pin, choice);
	}
	if ('reason' in choice) return reject(choice);
	if (choice.mode === 'lite') return reject({ reason: 'lite', prefix });

	const source = pinnableOf(await read(choice));
	return typeof source === 'string'
		? reject({ reason: source, prefix }, choice)
		: await retainReport(root, source);

	function reject(rejection: Rejection, skip?: ReportFile) {
		return {
			rejection,
			async recent() {
				return rejection.reason === 'ambiguous'
					? []
					: await recentReports(files, read, skip);
			},
		};
	}
}

/** Only promotion supplies the complete inputs for the conflict check. */
async function retainReport(root: string, source: FullSource) {
	const { id, startedAt, inputs } = source;
	const { harness } = inputs.run;
	const snapshot = { name: `${startedAt.replaceAll(':', '')}-${id}.json`, report: id, startedAt };
	const current = await readPin(root, harness, snapshot);
	const conflict = pinConflictOf(harness, inputs, current);
	if (typeof conflict !== 'undefined') throw new PinConflictError(conflict);

	const pin = pinOf(source);
	await retain(root, pin, snapshot, current);
	return await activate(root, pin, snapshot);
}

/** List retained Pins by evaluation time and mark the current Pin. */
export async function listPins(root: string, harness: string) {
	checkSelection(harness);
	using _ = await shareCheckout(root);

	const current = await selection(root, harness);
	if (typeof current !== 'undefined') await loadSnapshot(root, harness, current);

	const history = snapshotEntries(await snapshotNames(root, harness), current);
	const entries = history
		.toArray()
		.sort(({ startedAt: a, report: aId }, { startedAt: b, report: bId }) => {
			const order = Temporal.Instant.compare(a, b);
			return order === 0 ? compareCodeUnits(aId, bId) : order;
		});

	return entries.map(entry => ({
		report: entry.report,
		startedAt: entry.startedAt,
		current: entry.name === current?.name,
	}));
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
