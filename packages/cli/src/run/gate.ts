import {
	type CommandOutcome,
	erroredText,
	roleLabel,
	shortReportId,
	type Report,
} from '@ascendo/reporter';
import { formatDate } from '@ascendo/reporter-ansi';

export function runGate({ reason, details }: CommandOutcome) {
	const messages = new Set<string>();
	for (const {
		input: {
			harness,
			report: { stopped },
		},
		errored,
		failed,
		unresolved,
		regressed,
	} of details) {
		if (typeof stopped !== 'undefined') messages.add(stopMessage(stopped, harness));
		if (typeof errored !== 'undefined') {
			messages.add(`\`${harness}\`: ${erroredText(errored)}`);
		}
		if (failed > 0) {
			messages.add(`Grader requirements failed for \`${harness}\`. See the report.`);
		}
		if (unresolved > 0) {
			messages.add(`Unresolved evidence for \`${harness}\`. See the report.`);
		}
		if (typeof regressed !== 'undefined') {
			const { pin, roles } = regressed;
			messages.add(
				`The plugin REGRESSED against pin \`${shortReportId(pin.report)}\` (${formatDate(pin.startedAt)}) on the ${roles.map(role => roleLabel(role)).join(' and ')} for \`${harness}\`.`,
			);
		}
	}
	return { code: exitCode(reason), messages };
}

function stopMessage(stopped: NonNullable<Report['stopped']>, harness: string) {
	switch (stopped.reason) {
		case 'interrupt':
			return 'Aborted.';
		case 'rate_limit': {
			const resets =
				typeof stopped.resetsAt === 'undefined' ? '' : `; it resets at ${stopped.resetsAt}`;
			return `Stopped \`${harness}\` at the usage limit${resets}. Run again without \`--refresh\` to finish the suite.`;
		}
		case 'error':
			return stopped.message;
	}
}
function exitCode(reason: CommandOutcome['reason']) {
	switch (reason) {
		case 'success':
			return 0;
		case 'stopped':
		case 'errored':
			return 1;
		case 'regressed':
			return 2;
		case 'failed':
			return 3;
		case 'unresolved':
			return 4;
		case 'conflict':
			return 5;
		case 'interrupt':
			return 130;
	}
}
