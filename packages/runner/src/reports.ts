import { readdir } from 'node:fs/promises';

import { settleAll } from '@ascendo/adapter/settle';
import { AscendoError } from '@ascendo/core';

import { reportsDirectory } from '#artifacts.ts';
import { listReports as entries, type HarnessReport, loadReport, validHarness } from '#report.ts';
import { ifExists } from '#run/files.ts';
import { shareCheckout } from '#run/lock/index.ts';

export type { ReportFile } from '#report.ts';

const REPORT_ID_PREFIX = /^[a-fA-F0-9]{1,32}$/v;

/** Discover local reports across Harnesses without reading their contents. */
export async function listReportIds(root: string, signal?: AbortSignal) {
	using _ = await shareCheckout(root, signal);
	const directories = await ifExists(
		async () => await readdir(reportsDirectory(root), { withFileTypes: true }),
	);
	if (typeof directories === 'undefined') return [];

	const reports = await settleAll(
		directories
			.values()
			.filter(directory => directory.isDirectory() && validHarness(directory.name))
			.map(async ({ name: harness }) => {
				const files = await entries(root, harness);
				const groups = Map.groupBy(files, ({ id }) => id);
				return groups
					.entries()
					.filter(([, matches]) => matches.length === 1)
					.map(([id]) => ({ harness, id }))
					.toArray();
			}),
	);
	return reports.flat();
}

export async function listReports(root: string, harness: string) {
	using _ = await shareCheckout(root);
	return await entries(root, harness);
}

export interface ReportDocument extends HarnessReport {
	/** Original JSON text from the same read as the validated report. */
	readonly text: string;
}

/** Resolve a local report without executing the Suite or consulting the current Pin. */
export async function readReport({
	root,
	harness,
	id,
	signal,
}: {
	readonly root: string;
	readonly harness: string;
	readonly id: string;
	readonly signal?: AbortSignal;
	// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- Inference expands the entire report schema in the public declaration.
}): Promise<ReportDocument> {
	using _ = await shareCheckout(root, signal);
	if (!REPORT_ID_PREFIX.test(id)) {
		throw new AscendoError('Give a report ID or its hexadecimal prefix.');
	}

	const prefix = id.toLowerCase();
	const matches = await entries(root, harness, { prefix });
	const [entry] = matches;
	if (typeof entry === 'undefined') throw new AscendoError(`No report matches \`${prefix}\`.`);
	if (matches.length > 1) {
		throw new AscendoError(
			`Ambiguous report ID \`${prefix}\`: ${matches.map(({ id }) => `\`${id}\``).join(', ')}.`,
		);
	}

	const document = await loadReport(harness, entry, signal);
	if (typeof document === 'undefined') {
		throw new AscendoError(`Invalid report at \`${entry.file}\`.`);
	}

	return { ...document, file: entry.file, harness };
}
