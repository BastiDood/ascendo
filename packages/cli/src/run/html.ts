/** A missing module skips the HTML reports. Any other failure to load the reporter still fails. */
export async function importHtmlReporter() {
	try {
		import.meta.resolve('@ascendo/reporter-html');
	} catch (error) {
		if (Error.isError(error) && 'code' in error && error.code === 'ERR_MODULE_NOT_FOUND') {
			return;
		}
		throw error;
	}
	return await import('@ascendo/reporter-html');
}
