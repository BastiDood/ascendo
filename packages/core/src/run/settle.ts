/**
 * Waits for every promise before it fails, so that no sibling outlives the scope whose resources
 * it still uses, such as the evidence copy of a judge or a staging directory.
 */
export async function settleAll<Value>(promises: readonly Promise<Value>[]) {
	const results = await Promise.allSettled(promises);
	return results.map(result => settledValue(result));
}

export function settledValue<Value>(result: PromiseSettledResult<Value>) {
	if (result.status === 'rejected') throw result.reason;
	return result.value;
}
