import { z } from 'zod';

/**
 * A mapping whose keys are data, such as names or paths. It arrives as an object and leaves the schema as a
 * `Map`. A lookup in an object would also find inherited properties such as `constructor`.
 */
export function dictionary<Value extends z.ZodType>(value: Value) {
	return z.record(z.string(), value).transform(record => new Map(Object.entries(record)));
}
