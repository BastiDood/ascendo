const PERCENT = 0x25;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * The one spelling in which observation compares a tool call with a path: NFC, lower case, and one
 * `/` for every run of `/` and `\`. It looks at no context. It therefore parses nothing.
 */
export function normalizeText(text: string) {
	const folded = text.normalize('NFC').toLowerCase();
	let normalized = '';
	let start = 0;
	for (let index = 0; index < folded.length; ++index) {
		if (!isSeparator(folded.charAt(index))) continue;
		normalized += `${folded.slice(start, index)}/`;
		while (isSeparator(folded.charAt(index + 1))) ++index;
		start = index + 1;
	}
	return normalized + folded.slice(start);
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
 * The text with every `%XX` escape decoded as in a `file:` URL. An escape of a UTF-8 sequence
 * decodes to its character. A `%` without two hex digits stays.
 */
export function decodeEscapes(text: string) {
	const bytes = encoder.encode(text);
	const decoded = new Uint8Array(bytes.length);
	let length = 0;
	for (let index = 0; index < bytes.length; ++index) {
		const byte = bytes[index] ?? 0;
		decoded[length] = byte;
		++length;
		if (byte !== PERCENT) continue;

		const high = hexValue(bytes[index + 1]);
		const low = hexValue(bytes[index + 2]);
		if (typeof high === 'undefined' || typeof low === 'undefined') continue;

		decoded[length - 1] = high * 16 + low;
		index += 2;
	}
	return decoder.decode(decoded.subarray(0, length));
}

function hexValue(byte: number | undefined) {
	if (typeof byte === 'undefined') return;
	if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
	if (byte >= 0x61 && byte <= 0x66) return byte - 0x61 + 10;
	if (byte >= 0x41 && byte <= 0x46) return byte - 0x41 + 10;
}
