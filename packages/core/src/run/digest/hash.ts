import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';

import type { JsonValue } from 'type-fest';

import { compareCodeUnits } from '#order.ts';

export interface Entry {
	/** POSIX path relative to the root that the digest covers. */
	readonly path: string;
	/** From `hashFile`. */
	readonly hash: string;
}

/** A key of a JSON object with its value. */
type JsonField = readonly [key: string, field: JsonValue];

const CR = 0x0d;

// The BOM stays, so that decoding and encoding again returns the same bytes.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** An import can resolve differently even when every file still has the same digest. */
export function digestSources(entries: readonly Entry[], resolutions: readonly string[]) {
	const files = digestEntries(entries);
	return resolutions.length === 0 ? files : digestValue({ files, resolutions });
}

/** Paths are relative, so that clones on different machines and operating systems agree. */
export function digestEntries(entries: readonly Entry[]) {
	const lines = entries.map(({ path, hash }) => `${path}\0${hash}\n`).sort(compareCodeUnits);
	return hash(lines.join(''));
}

/** A digest of a JSON value that does not depend on the order of object keys. */
export function digestValue(value: JsonValue) {
	return hash(canonicalize(value));
}

function canonicalize(value: JsonValue): string {
	if (Array.isArray(value)) return `[${value.map(item => canonicalize(item)).join(',')}]`;
	if (typeof value !== 'object' || value === null) return JSON.stringify(value);

	const fields = Object.entries(value)
		.reduce<JsonField[]>((defined, [key, field]) => {
			if (typeof field !== 'undefined') defined.push([key, field]);
			return defined;
		}, [])
		.sort(([a], [b]) => compareCodeUnits(a, b))
		.map(([key, field]) => `${JSON.stringify(key)}:${canonicalize(field)}`);

	return `{${fields.join(',')}}`;
}

/** Text hashes with LF line endings, so that a CRLF checkout and an LF checkout agree. */
export function hashFile(content: Uint8Array) {
	return hash(normalize(content));
}

function hash(content: string | Uint8Array) {
	return createHash('sha256').update(content).digest('hex');
}

function normalize(content: Uint8Array) {
	// Without a CR, normalized text has the same bytes. The scans and copies below are then skipped.
	if (!content.includes(CR)) return content;
	// A NUL byte or bytes that are not UTF-8 mark binary content, which hashes as it is.
	return isUtf8(content) && !content.includes(0)
		? decoder.decode(content).replaceAll('\r\n', '\n')
		: content;
}
