/** The first progress line already includes the First Wave of every Role and Harness. */
export function waveNotice(previous: number, total: number) {
	if (previous === 0 || total === previous) return;

	return `Second Wave: added ${total - previous} Runs for precision. Planned total: ${previous} -> ${total}.`;
}
