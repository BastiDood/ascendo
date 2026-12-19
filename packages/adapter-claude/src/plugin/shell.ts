/**
 * The non-blank shell commands that Claude Code runs from the raw body of a skill or a command before
 * the model sees it: block forms, then inline forms. A fenced code block exempts neither form. Claude
 * Code escapes every argument that it substitutes. Only the text of the file therefore counts.
 */
export function inlineCommands(body: string) {
	return [...blockCommands(body), ...spanCommands(blankCodeSpans(body))];
}

const BLOCK_OPEN = '```!';
const FENCE = '```';
const TICK = '`';

/** Each ` ```! ` up to the next ` ``` `. */
function* blockCommands(text: string) {
	for (let from = 0; ;) {
		const open = text.indexOf(BLOCK_OPEN, from);
		if (open === -1) return;

		const close = text.indexOf(FENCE, open + BLOCK_OPEN.length);
		if (close === -1) return;

		const command = text.slice(open + BLOCK_OPEN.length, close).trim();
		if (command !== '') yield command;
		from = close + FENCE.length;
	}
}

/** Each ``!`command` `` at the start or after whitespace. The command can span lines. */
function* spanCommands(text: string) {
	for (let at = 0; at < text.length; ++at) {
		if (text.charAt(at) !== '!' || text.charAt(at + 1) !== TICK) continue;
		if (at > 0 && !isWhitespace(text.charAt(at - 1))) continue;

		const start = at + 2;
		const close = text.indexOf(TICK, start);
		if (close <= start) continue;

		const command = text.slice(start, close).trim();
		if (command !== '') yield command;
		at = close;
	}
}

/** Blanks each one-line code span that does not follow `!` or `` ` ``. */
function blankCodeSpans(text: string) {
	let blanked = '';
	let kept = 0;
	for (let open = 0; open < text.length; ++open) {
		if (text.charAt(open) !== TICK) continue;

		const close = spanEnd(text, open);
		if (close === -1) continue;

		if (!opensCommand(text.charAt(open - 1))) {
			blanked += `${text.slice(kept, open + 1)}${' '.repeat(close - open - 1)}`;
			kept = close;
		}
		open = close;
	}
	return `${blanked}${text.slice(kept)}`;
}

/** The closing backtick on the same line, or -1. */
function spanEnd(text: string, open: number) {
	let at = open + 1;
	while (at < text.length && text.charAt(at) !== TICK && text.charAt(at) !== '\n') ++at;
	return at > open + 1 && text.charAt(at) === TICK ? at : -1;
}

function opensCommand(before: string) {
	switch (before) {
		case '!':
		case TICK:
			return true;
		default:
			return false;
	}
}

/** `trim` removes exactly what `\s` matches. */
function isWhitespace(character: string) {
	return character.trim() === '';
}
