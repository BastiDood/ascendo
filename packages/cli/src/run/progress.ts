/** A second wave, a repeated run, or a blocked case changes the planned total. */
export function totalNotice(previous: number, total: number) {
	if (previous === 0 || total === previous) return;

	const change = total - previous;
	return `Planned Runs: ${total} (${change > 0 ? '+' : ''}${change})`;
}
