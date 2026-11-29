import { roleLabel, shortReportId, type Report } from '@ascendo/core';

/**
 * The message when a role of the plugin arm regressed against the pin; absent otherwise. A stopped
 * invocation keeps the exit code of its stop.
 */
export function regressionOf({ stopped, pin }: Pick<Report, 'stopped' | 'pin'>) {
	if (typeof stopped !== 'undefined' || typeof pin === 'undefined') return;

	const regressed = pin.plugin.filter(({ verdict }) => verdict === 'REGRESSED');
	if (regressed.length === 0) return;

	const roles = regressed.map(({ role }) => roleLabel(role)).join(' and ');
	return `The plugin regressed against the pin of ${pin.startedAt} (report ${shortReportId(pin.report)}) on the ${roles}.`;
}
