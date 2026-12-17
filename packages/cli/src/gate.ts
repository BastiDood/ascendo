import { commandOutcome, roleLabel, shortReportId, type Report } from '@ascendo/core';
import { formatDate } from '@ascendo/reporter-ansi';

export function runGate(...args: Parameters<typeof commandOutcome>) {
	const { reason, details } = commandOutcome(...args);
	const messages = new Set<string>();
	for (const { harness, stopped, failed, unresolved, regressions, pin } of details) {
		if (typeof stopped !== 'undefined') messages.add(stopMessage(stopped, harness));
		if (failed > 0) {
			messages.add(
				`Grader failure limits exceeded for \`${harness}\`. See the Plugin Runs in the report.`,
			);
		}
		if (unresolved > 0) {
			messages.add(`Unresolved Plugin evidence for \`${harness}\`. See the report.`);
		}
		if (typeof pin !== 'undefined' && regressions.length > 0) {
			const roles = regressions.map(role => roleLabel(role)).join(' and ');
			messages.add(
				`The plugin REGRESSED against pin \`${shortReportId(pin.report)}\` (${formatDate(pin.startedAt)}) on the ${roles} for \`${harness}\`.`,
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
			return `Stopped \`${harness}\` at the usage limit${resets}. Run again to finish the suite.`;
		}
		case 'error':
			return stopped.message;
	}
}
function exitCode(reason: ReturnType<typeof commandOutcome>['reason']) {
	switch (reason) {
		case 'success':
			return 0;
		case 'stopped':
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
