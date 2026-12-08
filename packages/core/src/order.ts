/** Unlike `localeCompare`, the order is the same on every machine. Results therefore stay reproducible. */
export function compareCodeUnits(a: string, b: string) {
	if (a < b) return -1;
	return a > b ? 1 : 0;
}
