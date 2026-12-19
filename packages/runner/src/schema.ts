import { z } from 'zod';

/** A predicate of whether `schema` accepts a value. Only a `ZodError` counts as a rejection. */
export function accepts(schema: z.ZodType) {
	return (value: unknown) => {
		try {
			schema.parse(value);
		} catch (error) {
			if (error instanceof z.ZodError) return false;
			throw error;
		}
		return true;
	};
}
