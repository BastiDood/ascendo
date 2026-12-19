/** Absent when the file is missing, so that a missing file is an expected outcome and not a failure. */
export async function ifExists<Value>(read: () => Promise<Value>) {
	try {
		return await read();
	} catch (error) {
		// A call that takes the error would count as recording it before the rethrow.
		if (
			typeof error === 'object' &&
			error !== null &&
			'code' in error &&
			error.code === 'ENOENT'
		) {
			return;
		}
		throw error;
	}
}
