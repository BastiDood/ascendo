/** Omit absent native metadata. Empty strings and zero timestamps are evidence. */
export function metadata<T extends Record<string, string | number | null | undefined>>(fields: T) {
	const result: Partial<{ [K in keyof T]: NonNullable<T[K]> }> = {};
	for (const key in fields) {
		if (!Object.hasOwn(fields, key)) continue;
		const value = fields[key];
		if (value !== null && typeof value !== 'undefined') result[key] = value;
	}
	return result;
}
