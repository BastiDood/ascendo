const BYTE = { unit: 'byte', size: 1 } as const;

/** Decimal units, as file managers show them. */
const SIZES = [
	BYTE,
	{ unit: 'kilobyte', size: 1e3 },
	{ unit: 'megabyte', size: 1e6 },
	{ unit: 'gigabyte', size: 1e9 },
	{ unit: 'terabyte', size: 1e12 },
] as const;

/** A size in the largest unit that it reaches, such as `180 MB`. */
export function sizeText(bytes: number) {
	const { unit, size } = SIZES.findLast(({ size: own }) => bytes >= own) ?? BYTE;
	const format = new Intl.NumberFormat('en', {
		style: 'unit',
		unit,
		maximumSignificantDigits: 3,
	});
	return format.format(bytes / size);
}
