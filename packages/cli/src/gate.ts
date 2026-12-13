import { roleLabel, shortReportId, type Report } from '@ascendo/core';
import { formatDate } from '@ascendo/reporter-ansi';

/**
 * The message when a role of the plugin condition regressed against the pin; absent otherwise. A stopped
 * invocation keeps the exit code of its stop.
 */
export function regressionOf({ stopped, pin }: Pick<Report, 'stopped' | 'pin'>) {
	if (typeof stopped !== 'undefined' || typeof pin === 'undefined') return;

	const regressed = pin.plugin.filter(({ verdict }) => verdict === 'REGRESSED');
	if (regressed.length === 0) return;

	const roles = regressed.map(({ role }) => roleLabel(role)).join(' and ');
	return `The plugin REGRESSED against pin \`${shortReportId(pin.report)}\` (${formatDate(pin.startedAt)}) on the ${roles}.`;
}
