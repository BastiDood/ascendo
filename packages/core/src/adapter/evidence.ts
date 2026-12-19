import { posix, win32 } from 'node:path';

import type { ToolAction } from '#contract/trace.ts';

/** Resolve a Harness-reported read against the recorded command directory. Keep external paths distinct. */
export function readAction(path: string, cwd?: string) {
	const file = path.replaceAll('\\', '/');
	const absolute =
		typeof cwd === 'string' && !win32.isAbsolute(file) && !file.startsWith('{{ascendo:')
			? `${cwd.replaceAll('\\', '/')}/${file}`
			: file;

	const separator = absolute.indexOf('/');
	const root = separator === -1 ? absolute : absolute.slice(0, separator);
	const workspace =
		root === '{{ascendo:cwd}}' || (root.startsWith('{{ascendo:cwd:') && root.endsWith('}}'));
	const target = workspace && separator !== -1 ? absolute.slice(separator + 1) : absolute;
	return { type: 'read', path: posix.normalize(target) } satisfies ToolAction;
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
