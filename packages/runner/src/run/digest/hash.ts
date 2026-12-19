import { isUtf8 } from 'node:buffer';
import { hash } from 'node:crypto';

import { compareCodeUnits } from '@ascendo/adapter/order';
import stable from 'safe-stable-stringify';
import type { JsonValue } from 'type-fest';

export interface Entry {
	/** POSIX path relative to the root that the digest covers. */
	readonly path: string;
	/** From `hashFile`. */
	readonly hash: string;
}

const stringify = stable.configure({ circularValue: TypeError });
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
	return hash('sha256', lines.join(''));
}

/** A digest of a JSON value that does not depend on the order of object keys. */
export function digestValue(value: JsonValue) {
	return hash('sha256', stringify(value));
}

/** Text hashes with LF line endings, so that a CRLF checkout and an LF checkout agree. */
export function hashFile(content: Uint8Array) {
	return hash('sha256', normalize(content));
}

function normalize(content: Uint8Array) {
	// Without a CR, normalized text has the same bytes. The scans and copies below are then skipped.
	if (!content.includes(CR)) return content;
	// A NUL byte or bytes that are not UTF-8 mark binary content, which hashes as it is.
	return isUtf8(content) && !content.includes(0)
		? decoder.decode(content).replaceAll('\r\n', '\n')
		: content;
}
