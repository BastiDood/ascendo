/** The first progress line already includes the First Wave of every Role and Harness. */
export function waveNotice(previous: number, total: number) {
	if (previous === 0 || total === previous) return;

	return `Second Wave: updated to ${total} Runs (+${total - previous}) for precision.`;
}
