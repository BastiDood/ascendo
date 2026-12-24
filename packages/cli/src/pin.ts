import { cwd, stderr, stdout } from 'node:process';

import { PARTS, partLabel, shortReportId } from '@ascendo/reporter';
import { listPins, setPin } from '@ascendo/runner/pin';

import { paint, paintError } from '#style.ts';

export async function select(harness: string, prefix?: string) {
	const selection = { root: cwd(), harness };
	const options = typeof prefix === 'undefined' ? selection : { ...selection, prefix };
	const { file, pin: selected, versions } = await setPin(options);

	stdout.write(
		`${paint('green', 'Pinned')} report ${paint('bold', `\`${shortReportId(selected.report)}\``)} of \`${harness}\` ${paint('dim', `(${selected.startedAt})`)}\n${paint('dim', `\`${file}\``)}\n`,
	);

	for (const part of PARTS) {
		if (versions[part].length > 1) {
			stderr.write(
				`${paintError('yellow', 'Mixed Versions')}  The pin of \`${harness}\` mixes ${partLabel(part)} of the harness versions ${versions[part].map(version => `\`${version}\``).join(', ')}.\n`,
			);
		}
	}
}

export async function list(harness: string) {
	const entries = await listPins(cwd(), harness);
	if (entries.length === 0) stdout.write(`No Pins for \`${harness}\`.\n`);
	for (const { report, startedAt, current } of entries) {
		const name = `\`${report}\``;
		const label = current
			? `${paint('bold', name)}  ${paint('green', 'Current')}`
			: paint('reset', name);
		stdout.write(`${paint('dim', startedAt)}  ${label}\n`);
	}
}
