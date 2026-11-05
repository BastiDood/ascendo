/** Unlike `localeCompare`, the order is the same on every machine, so results stay reproducible. */
export function compareCodeUnits(a: string, b: string) {
	if (a < b) return -1;
	if (a > b) return 1;
	return 0;
}
