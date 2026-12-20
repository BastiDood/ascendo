import { stderr } from 'node:process';

export async function importHtmlReporter() {
	let reporter: typeof import('@ascendo/reporter-html');
	try {
		reporter = await import('@ascendo/reporter-html');
	} catch (error) {
		if (!Error.isError(error) || !('code' in error) || error.code !== 'ERR_MODULE_NOT_FOUND') {
			throw error;
		}
		stderr.write(
			`${error.message}\nSkipping HTML reports. To install the reporter, run \`pnpm add -D @ascendo/reporter-html\`.\n`,
		);
		return;
	}

	// Load the renderer before the Suite starts any paid Sessions.
	await import('@ascendo/reporter-html/render');
	return reporter;
}
