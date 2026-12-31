/** Another Attempt or a repeated Run changes the planned total. */
export function totalNotice(previous: number, total: number) {
	if (total === previous) return;
	if (previous === 0) return `Planned Runs: ${total}`;

	const change = total - previous;
	return `Planned Runs: ${total} (${change > 0 ? '+' : ''}${change})`;
}
