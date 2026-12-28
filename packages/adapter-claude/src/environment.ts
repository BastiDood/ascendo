const UNIX = ['PATH', 'SHELL'];
const WINDOWS = ['PATH', 'SystemRoot', 'ComSpec', 'PATHEXT', 'CLAUDE_CODE_GIT_BASH_PATH'];

/** The SDK replaces the environment. Keep only what the shell and sandbox need for discovery. */
export function executionEnvironment(
	host: Readonly<Record<string, string | undefined>>,
	platform: NodeJS.Platform,
) {
	const env: Record<string, string> = {};
	let names = UNIX;
	let keys: string[] = [];
	// A copy of the Windows environment loses the case-insensitive lookup of `process.env`.
	if (platform === 'win32') {
		names = WINDOWS;
		keys = Object.keys(host);
	}
	for (const name of names) {
		let value = host[name];
		if (typeof value === 'undefined') {
			const upper = name.toUpperCase();
			for (const key of keys) {
				if (key.toUpperCase() !== upper) continue;
				value = host[key];
				if (typeof value !== 'undefined') break;
			}
		}
		if (typeof value !== 'undefined') env[name] = value;
	}
	return env;
}
