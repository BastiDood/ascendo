import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { compareCodeUnits } from '@ascendo/adapter/order';
import { AscendoError } from '@ascendo/core';
import { ReportSchema, type Report } from '@ascendo/reporter';

import { reportsDirectory } from '#artifacts.ts';
import { ifExists, move, parseJson, StagedPath } from '#run/files.ts';
import { HarnessId } from '#run/harness-id.ts';
import type { Mode } from '#run/mode.ts';
import { accepts } from '#schema.ts';

const REPORT_SUFFIX = /-(?:lite|full)-(?<id>[0-9a-f]{32})\.json$/v;
export const validHarness = accepts(HarnessId);

/** The report of one harness and the file that holds it. */
export interface HarnessReport {
	readonly harness: string;
	readonly file: string;
	readonly report: Report;
}

export interface ReportFile {
	readonly name: string;
	readonly file: string;
	readonly id: string;
	readonly mode: Mode;
	readonly startedAt: string;
}

/** Caller holds the checkout lock throughout selection. */
export async function listReports(
	root: string,
	harness: string,
	filter?: { readonly prefix: string },
) {
	if (!validHarness(harness)) throw new AscendoError(`Invalid Harness ID: \`${harness}\`.`);

	const directory = join(reportsDirectory(root), harness);
	const files = await ifExists(async () => await readdir(directory, { withFileTypes: true }));
	return typeof files === 'undefined'
		? []
		: reportFilesOf(
				directory,
				files
					.values()
					.filter(file => file.isFile())
					.map(({ name }) => name),
				filter?.prefix,
			);
}

export function reportFilesOf(directory: string, names: Iterable<string>, prefix = '') {
	const entries: ReportFile[] = [];
	for (const name of names) {
		const match = REPORT_SUFFIX.exec(name);
		if (typeof match?.groups === 'undefined') continue;

		const { id } = match.groups;
		const mode: Mode = name.startsWith('-lite-', match.index) ? 'lite' : 'full';
		if (typeof id === 'undefined' || !id.startsWith(prefix)) continue;

		const startedAt = parseTimestamp(name.slice(0, match.index));
		if (typeof startedAt === 'undefined') continue;
		entries.push({ file: join(directory, name), name, id, startedAt, mode });
	}
	// Drop the UTC suffix so a whole second sorts before its fractions.
	return entries.sort(({ startedAt: a }, { startedAt: b }) =>
		compareCodeUnits(b.slice(0, -1), a.slice(0, -1)),
	);
}

/** A report ID prefix selects one report. Several matches never resolve to one of them. */
export function uniqueMatch(matches: readonly ReportFile[], prefix: string) {
	const [entry, ...rest] = matches;
	if (typeof entry === 'undefined') throw new AscendoError(`No report matches \`${prefix}\`.`);
	if (rest.length === 0) return entry;
	throw new AscendoError(
		`Ambiguous report ID \`${prefix}\`: ${matches.map(({ id }) => `\`${id}\``).join(', ')}.`,
	);
}

/** Round-trip the compact UTC timestamp shared by reports and Pins. */
export function parseTimestamp(timestamp: string) {
	let instant: Temporal.Instant;
	try {
		instant = Temporal.Instant.from(timestamp);
	} catch (error) {
		if (error instanceof RangeError) return;
		throw error;
	}

	const startedAt = instant.toString();
	if (startedAt.replaceAll(':', '') === timestamp) return startedAt;
}

/** Use one ID across Harnesses and preserve the start time of the Invocation. */
export async function writeReport(root: string, harness: string, report: Report) {
	const directory = join(reportsDirectory(root), harness);
	await mkdir(directory, { recursive: true });
	const file = join(
		directory,
		`${[report.startedAt.replaceAll(':', ''), report.mode, report.id].join('-')}.json`,
	);
	await using staged = new StagedPath(`${file}.tmp`);
	await writeFile(staged.path, `${JSON.stringify(report)}\n`, { flag: 'wx' });
	await move(staged.path, file);
	return file;
}

/** Replay and Pin selection agree on both the persisted format and the file identity. */
export async function loadReport(
	harness: string,
	{ file, id, startedAt, mode }: ReportFile,
	signal?: AbortSignal,
) {
	const text = await ifExists(async () => await readFile(file, { encoding: 'utf8', signal }));
	signal?.throwIfAborted();
	if (typeof text === 'undefined') return;

	const report = parseJson(text, ReportSchema);
	if (
		report?.id === id &&
		report.startedAt === startedAt &&
		report.mode === mode &&
		report.settings.run.harness === harness &&
		report.inputs.run.harness === harness &&
		(typeof report.pinConflict === 'undefined' || report.pinConflict.harness === harness)
	) {
		return { report, text };
	}
}
