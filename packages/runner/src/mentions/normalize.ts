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
