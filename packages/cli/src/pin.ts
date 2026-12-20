import { cwd, stderr, stdout } from 'node:process';

import { PARTS, partLabel, shortReportId } from '@ascendo/reporter';
import { listPins, setPin } from '@ascendo/runner/pin';

export async function select(harness: string, prefix?: string) {
	const selection = { root: cwd(), harness };
	const {
		file,
		pin: selected,
		versions,
	} = await (typeof prefix === 'undefined'
		? setPin(selection)
		: setPin({ ...selection, prefix }));

	stdout.write(
		`Selected report \`${shortReportId(selected.report)}\` (${selected.startedAt}) of \`${harness}\` at \`${file}\`.\n`,
	);

	for (const part of PARTS) {
		if (versions[part].length > 1) {
			stderr.write(
				`The pin of \`${harness}\` mixes ${partLabel(part)} of the harness versions ${versions[part].map(version => `\`${version}\``).join(', ')}.\n`,
			);
		}
	}
}

export async function list(harness: string) {
	const entries = await listPins(cwd(), harness);
	if (entries.length === 0) stdout.write(`No Pins for \`${harness}\`.\n`);
	for (const { report, startedAt, current } of entries) {
		stdout.write(`${startedAt}  \`${report}\`${current ? '  (current)' : ''}\n`);
	}
}
