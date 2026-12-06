const PERCENT = 0x25;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The one spelling in which observation compares a tool call with a path: NFC, lower case, and one
 * `/` for every run of `/` and `\`. It looks at no context, so it parses nothing.
 */
export function normalizeText(text: string) {
	let normalized = '';
	let separated = false;
	for (const char of text.normalize('NFC').toLowerCase()) {
		const separator = isSeparator(char);
		if (separator && separated) continue;
		normalized += separator ? '/' : char;
		separated = separator;
	}
	return normalized;
}

function isSeparator(char: string) {
	switch (char) {
		case '/':
		case '\\':
			return true;
		default:
			return false;
	}
}

/**
 * The text with every `%XX` escape decoded, as in a `file:` URL. An escape of a UTF-8 sequence
 * decodes to its character; a `%` without two hex digits stays.
 */
export function decodeEscapes(text: string) {
	const bytes = encoder.encode(text);
	const decoded = new Uint8Array(bytes.length);
	let length = 0;
	for (let index = 0; index < bytes.length; ++index) {
		const byte = bytes[index] ?? 0;
		const high = hexValue(bytes[index + 1]);
		const low = hexValue(bytes[index + 2]);
		if (byte === PERCENT && typeof high !== 'undefined' && typeof low !== 'undefined') {
			decoded[length] = high * 16 + low;
			index += 2;
		} else {
			decoded[length] = byte;
		}
		++length;
	}
	return decoder.decode(decoded.subarray(0, length));
}

function hexValue(byte: number | undefined) {
	if (typeof byte === 'undefined') return;
	const char = String.fromCodePoint(byte);
	if (char >= '0' && char <= '9') return byte - 0x30;
	if (char >= 'a' && char <= 'f') return byte - 0x61 + 10;
	if (char >= 'A' && char <= 'F') return byte - 0x41 + 10;
}
