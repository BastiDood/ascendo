import type { JsonArray, JsonObject, JsonPrimitive, JsonValue } from 'type-fest';

/** A value that a cell shows as it is; a nested object spreads into rows of its own. */
export type Leaf = JsonPrimitive | JsonArray;

/** Each leaf of a JSON object by its path, with a dot between the keys. An array stays one leaf. */
export function flatten(object: JsonObject) {
	const leaves = new Map<string, Leaf>();
	collect(leaves, object, []);
	return leaves;
}

/** Adds each leaf below `value` to `leaves` by its path. */
function collect(leaves: Map<string, Leaf>, value: JsonValue, path: readonly string[]) {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		leaves.set(path.join('.'), value);
		return;
	}
	for (const [key, item] of Object.entries(value)) collect(leaves, item, [...path, key]);
}
