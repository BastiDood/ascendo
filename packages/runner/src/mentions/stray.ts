/** The packages of a plugin. Its copy links them. No list of its files names them. */
const PACKAGES = 'node_modules';

interface Surroundings {
	/** The text spells the whole root of another plugin and not the one of this plugin. */
	readonly elsewhere: boolean;
	/** The text had a backslash before its normalization. */
	readonly escapes: boolean;
}

/**
 * Whether the normalized text goes on at `left` to something other than the files of a plugin. No path of the
 * plugin has the character at `left`. The text names another plugin or a path that no file has. Only a plain
 * path up to its end tells the latter. Anything else in it, such as a glob, a variable, a regular
 * expression, or a short name of Windows, can still match a file.
 */
export function straysAt(text: string, left: number, { elsewhere, escapes }: Surroundings) {
	if (!isPlain(text.charAt(left))) return false;
	if (elsewhere) return true;

	const start = text.lastIndexOf('/', left) + 1;
	let nameEnd = left;
	while (isNamePart(text.charAt(nameEnd))) ++nameEnd;

	// `tracker\nskills` can be the root and a line break. Normalization made a separator of the backslash. A
	// name of one character can be a class of a regular expression such as `\w`.
	if (escapes && (nameEnd - start === 1 || canEscape(text.charAt(start)))) return false;

	let end = nameEnd;
	while (text.charAt(end) === '/' || isNamePart(text.charAt(end))) ++end;

	return (
		endsPath(text, end) &&
		// Some runtimes load `run.ts` for `run.js`.
		!text.slice(start, left).includes('.') &&
		!text.slice(start, end).includes(PACKAGES)
	);
}

/** Whether the path ends at this place of a command, a script, or a printed line. */
export function endsPath(text: string, at: number) {
	switch (text.charAt(at)) {
		// The text ends here.
		case '':
		case ' ':
		case '\t':
		case '\r':
		case '\n':
		case '"':
		case "'":
		case '`':
		case ';':
		case ',':
		case ':':
		case '&':
		case '<':
		case '>':
		case ')':
		case ']':
		case '}':
			return true;
		default:
			return false;
	}
}

/** Whether the character after a backslash can make an escape. */
function canEscape(char: string) {
	switch (char) {
		case '0':
		case '1':
		case '2':
		case '3':
		case '4':
		case '5':
		case '6':
		case '7':
		case 'a':
		case 'b':
		case 'e':
		case 'f':
		case 'n':
		case 'r':
		case 't':
		case 'u':
		case 'v':
		case 'x':
			return true;
		default:
			return false;
	}
}

function isNamePart(char: string) {
	return char === '.' || isPlain(char);
}

function isPlain(char: string) {
	switch (char) {
		case '_':
		case '-':
			return true;
		default:
			return (char >= 'a' && char <= 'z') || (char >= '0' && char <= '9');
	}
}
