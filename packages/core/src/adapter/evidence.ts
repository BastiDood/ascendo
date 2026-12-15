import type { NativeEntry } from '#contract/trace.ts';

/** Normalization and native Graders share each decoded entry for its lifetime. */
export function nativeDecoder<T extends { readonly kind: string }>(
	parse: (value: NativeEntry['value']) => T,
) {
	const decoded = new WeakMap<Pick<NativeEntry, 'value'>, T>();
	return (entry: Pick<NativeEntry, 'value'>) => {
		const prior = decoded.get(entry);
		if (typeof prior !== 'undefined') return prior;

		const result = parse(entry.value);
		decoded.set(entry, result);
		return result;
	};
}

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
