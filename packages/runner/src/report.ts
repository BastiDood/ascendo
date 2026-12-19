import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Report } from '@ascendo/reporter';

import { reportsDirectory } from '#artifacts.ts';
import { move } from '#run/files.ts';

/** Use one ID across Harnesses and preserve the start time of the Invocation. */
export async function writeReport(root: string, harness: string, report: Report) {
	const directory = join(reportsDirectory(root), harness);
	await mkdir(directory, { recursive: true });
	const file = join(
		directory,
		`${[report.startedAt.replaceAll(':', ''), report.mode, report.id].join('-')}.json`,
	);
	const staging = `${file}.tmp`;
	await writeFile(staging, `${JSON.stringify(report, null, '\t')}\n`, { flag: 'wx' });
	await move(staging, file);
	return file;
}
