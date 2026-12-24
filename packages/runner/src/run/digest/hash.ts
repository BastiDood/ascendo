import { isUtf8 } from 'node:buffer';
import { hash } from 'node:crypto';

import type { ToolDefinition } from '@ascendo/core/harness';
import { ascending } from 'd3-array';
import stable from 'safe-stable-stringify';
import type { JsonValue, UnknownRecord } from 'type-fest';

export interface Entry {
	/** POSIX path relative to the root that the digest covers. */
	readonly path: string;
	/** From `hashFile`. */
	readonly hash: string;
}

const canonicalJson = stable.configure({ circularValue: TypeError });
const CR = 0x0d;

// The BOM stays, so that decoding and encoding again returns the same bytes.
const DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** An import can resolve differently even when every file still has the same digest. */
export function digestSources(entries: Iterable<Entry>, resolutions: readonly string[]) {
	const files = digestEntries(entries);
	// The fields are already in lexical order. The Module Graph sorts the resolutions.
	return resolutions.length === 0 ? files : digestOrdered({ files, resolutions });
}

/** Paths are relative, so that clones on different machines and operating systems agree. */
export function digestEntries(entries: Iterable<Entry>) {
	const lines = Array.from(entries, ({ path, hash }) => `${path}\0${hash}\n`).sort(ascending);
	return hash('sha256', lines.join(''));
}

interface SourceInventory {
	readonly files: string;
	readonly resolutions: readonly string[];
}

/** Source inventories are already canonical. The Harness sees Tool and schema field order. */
export function digestOrdered(value: SourceInventory | readonly ToolDefinition[]) {
	const json = JSON.stringify(value);
	return hash('sha256', json);
}

/** The Store names a Reach by the same sorted JSON it writes, excluding the final newline. */
export function encodeReach(reached: ReadonlySet<string>) {
	const json = JSON.stringify(reached.values().toArray().sort());
	return { digest: hash('sha256', json), content: `${json}\n` };
}

/** Pin comparisons need equality only. Avoid hashing both values or encoding scalar settings. */
export function sameValue(left: JsonValue, right: JsonValue) {
	return (
		left === right ||
		(left !== null &&
			right !== null &&
			typeof left === 'object' &&
			typeof right === 'object' &&
			canonicalJson(left) === canonicalJson(right))
	);
}

/** A digest of a JSON value that does not depend on the order of object keys. */
export function digestValue(value: JsonValue) {
	return hash('sha256', canonicalJson(value));
}

/** The same for parsed JSON whose fields Ascendo does not all know. Any change of one changes the digest. */
export function digestOpen(value: UnknownRecord) {
	return hash('sha256', canonicalJson(value));
}

/** Text hashes with LF line endings, so that a CRLF checkout and an LF checkout agree. */
export function hashFile(content: Uint8Array) {
	return hash('sha256', normalize(content));
}

/** The Store compares portable text. Workspace changes compare the original bytes. */
export function workspaceHashes(content: Uint8Array) {
	const normalized = normalize(content);
	const exact = hash('sha256', content);
	const portable = normalized === content ? exact : hash('sha256', normalized);
	return { exact, portable };
}

function normalize(content: Uint8Array) {
	// Without a CR, normalized text has the same bytes. The scans and copies below are then skipped.
	if (!content.includes(CR)) return content;
	// A NUL byte or bytes that are not UTF-8 mark binary content, which hashes as it is.
	if (content.includes(0) || !isUtf8(content)) return content;

	const text = DECODER.decode(content);
	return text.includes('\r\n') ? text.replaceAll('\r\n', '\n') : content;
}
