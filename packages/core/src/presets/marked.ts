import { Lexer, type MarkedToken, type Token, type Tokens } from 'marked';

/** Extract Markdown text without rendering HTML. Keep inline fragments of a word together. */
export function textContent(markdown: string) {
	// Explicit options isolate grading from extensions installed on the global `marked` instance.
	const tokens = Lexer.lex(markdown, { gfm: true });
	return joinText(tokens, '\n');
}

function joinText(tokens: readonly Token[], separator: string) {
	let result = '';
	// Only extension tokenizers can emit tokens outside `MarkedToken`.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion
	for (const token of tokens as readonly MarkedToken[]) {
		const text = textOf(token);
		if (text.length === 0) continue;
		if (result.length > 0) result += separator;
		result += text;
	}
	return result;
}

function textOf(token: MarkedToken): string {
	switch (token.type) {
		case 'space':
		case 'hr':
		case 'def':
		case 'checkbox':
		case 'html':
			return '';
		case 'br':
			return '\n';
		case 'escape':
		case 'codespan':
		case 'code':
			return token.text;
		case 'text':
			return typeof token.tokens === 'undefined' ? token.text : joinText(token.tokens, '');
		case 'heading':
		case 'paragraph':
		case 'em':
		case 'strong':
		case 'del':
		case 'image':
		case 'link':
			return joinText(token.tokens, '');
		case 'blockquote':
		case 'list_item':
			return joinText(token.tokens, '\n');
		case 'list':
			return joinText(token.items, '\n');
		case 'table': {
			let text = rowText(token.header);
			for (const row of token.rows) text += `\n${rowText(row)}`;
			return text;
		}
	}
}

function rowText(row: readonly Tokens.TableCell[]) {
	let text = '';
	let separator = '';
	for (const { tokens } of row) {
		text += separator + joinText(tokens, '');
		separator = '\t';
	}
	return text;
}
